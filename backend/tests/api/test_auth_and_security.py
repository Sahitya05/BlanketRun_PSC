import time

import jwt
import pytest

from src.api.app import ConfigError, build_deps
from src.config import Config
from src.local_server import serve
from src.services import inventory
from src.services.context import Actor
from tests.api.conftest import claim, seed_user


# ---------------------------------------------------------------- authentication
def test_public_and_protected_basics(api, w):
    assert api.get("/health").json == {"status": "ok"}
    assert api.get("/me").status == 401
    me = api.get("/me", "adm").json
    assert me["role"] == "NGO_ADMIN" and "password" not in me


@pytest.mark.parametrize("header", ["", "Basic abc", "Bearer", "Bearer ", "bearer", "Token abc.def.ghi", "Bearer not.a.jwt"])
def test_bad_authorization_headers_401(api, header):
    r = api.call("GET", "/me", headers={"Authorization": header})
    assert r.status == 401 and r.headers["WWW-Authenticate"].startswith("Bearer")
    assert "Traceback" not in r.text


def test_expired_token_is_401_token_expired(api, w):
    from src.auth.tokens import DemoAuthenticator
    d = api.deps.demo
    tok = jwt.encode({"iss": "blanketrun-demo", "sub": "adm", "token_use": "access", "iat": 1, "exp": int(time.time()) - 3600}, d._secret, algorithm="HS256")
    r = api.call("GET", "/me", token=tok)
    assert r.status == 401 and r.json["error"]["code"] == "token_expired"


def test_forged_token_signed_with_other_secret_rejected(api, w):
    tok = jwt.encode({"iss": "blanketrun-demo", "sub": "adm", "token_use": "access", "iat": 1, "exp": int(time.time()) + 999}, "attacker-secret-attacker-secret-1234", algorithm="HS256")
    r = api.call("GET", "/admin/analytics", token=tok)
    assert r.status == 401 and r.json["error"]["code"] == "invalid_token"


def test_unknown_profile_and_disabled_account_are_403(api, w):
    assert api.get("/me", token=api.deps.demo.issue("ghost-user")[0]).status == 403
    assert api.put("/users/vol1/active", {"active": False}, "adm").status == 200
    r = api.get("/me", "vol1")
    assert r.status == 403 and "disabled" in r.json["error"]["message"]
    assert api.put("/users/vol1/active", {"active": True}, "adm").status == 200
    assert api.get("/me", "vol1").status == 200


def test_role_is_never_taken_from_the_client(api, w):
    for hdr in ({"X-User-Role": "NGO_ADMIN"}, {"X-Role": "admin"}, {"x-amzn-role": "admin"}):
        assert api.get("/admin/analytics", "vol0", headers=hdr).status == 403
    assert api.put("/me", {"name": "Eve", "role": "NGO_ADMIN"}, "vol0").status == 422        # role is not an accepted field
    assert api.get("/admin/analytics", "vol0", query={"role": "NGO_ADMIN"}).status == 403
    assert api.get("/me", "vol0").json["role"] == "VOLUNTEER"


def test_admin_cannot_lock_themselves_out_and_role_changes_apply_immediately(api, w):
    assert api.put("/users/adm/role", {"role": "VOLUNTEER"}, "adm").status == 409
    assert api.put("/users/adm/active", {"active": False}, "adm").status == 409
    assert api.get("/admin/analytics", "vol3").status == 403
    assert api.put("/users/vol3/role", {"role": "NGO_ADMIN"}, "adm").json["role"] == "NGO_ADMIN"
    assert api.get("/admin/analytics", "vol3").status == 200        # same (still valid) token, new DB role
    assert api.put("/users/vol3/role", {"role": "ROOT"}, "adm").status == 422


# ---------------------------------------------------------------- demo mode safety
def test_demo_mode_cannot_be_enabled_in_production():
    with pytest.raises(ValueError, match="production"):
        Config(app_env="production", demo_mode=True)
    with pytest.raises(ValueError):
        Config.from_env({"APP_ENV": "production", "DEMO_MODE": "true"})
    assert Config().demo_mode is False and Config.from_env({}).demo_mode is False   # off unless explicitly enabled


def test_production_requires_real_auth_config_and_has_no_demo_routes():
    with pytest.raises(ConfigError, match="COGNITO"):
        build_deps(Config(app_env="production"))
    from tests.api.test_cognito_flow import cognito_api
    api = cognito_api()
    assert api.get("/auth/demo-users").status == 404
    assert api.post("/auth/demo-login", {"user_id": "u_admin"}).status == 404
    assert api.deps.demo is None


def test_local_server_refuses_production():
    with pytest.raises(ConfigError, match="production"):
        serve(Config(app_env="production", cognito_user_pool_id="p", cognito_client_id="c"))


def test_demo_login_only_for_seed_users_and_lists_no_secrets(api, w):
    seed_user(api.deps.ctx.store, "real1", "admin", is_seed=False)
    assert api.post("/auth/demo-login", {"user_id": "real1"}).status == 404        # real accounts can never be minted tokens
    ok = api.post("/auth/demo-login", {"user_id": "adm"})
    assert ok.status == 200 and api.get("/me", token=ok.json["access_token"]).json["id"] == "adm"
    users = api.get("/auth/demo-users").json
    assert "warning" in users and all(set(u) == {"id", "name", "role"} for u in users["users"])


# ---------------------------------------------------------------- role matrix (every guarded route)
A, CM, SM, V = "adm", "cm1", "sm1", "vol0"
MATRIX = [  # (method, path, body, allowed users)
    ("GET", "/users", None, {A}), ("POST", "/users", {}, {A}), ("PUT", "/users/x/role", {}, {A}), ("PUT", "/users/x/active", {}, {A}),
    ("POST", "/centres", {}, {A}), ("POST", "/shelters", {}, {A}), ("PUT", "/shelters/x", {}, {A, SM}),
    ("GET", "/donations", None, {A, CM}), ("POST", "/donations", {}, {A, CM}), ("GET", "/donations/x", None, {A, CM}),
    ("POST", "/donations/x/stock", {}, {A, CM}), ("POST", "/donations/x/inspection", {}, {A, CM}),
    ("POST", "/requests", {}, {A, SM}), ("PUT", "/requests/x", {}, {A, SM}), ("POST", "/requests/x/cancel", {}, {A, SM}),
    ("POST", "/requests/x/approve", {}, {A}), ("POST", "/requests/x/reject", {}, {A}),
    ("GET", "/matching/requests/x", None, {A, SM}), ("GET", "/matching/donations/x", None, {A, CM}), ("GET", "/opportunities", None, {A, V}),
    ("POST", "/reservations", {}, {V}), ("POST", "/reservations/x/cancel", {}, {A, V}),
    ("POST", "/deliveries/x/pickup", {}, {A, V}), ("POST", "/deliveries/x/transit", {}, {A, V}), ("POST", "/deliveries/x/deliver", {}, {A, V}),
    ("POST", "/deliveries/x/receipt", {}, {A, SM}),
    ("GET", "/admin/analytics", None, {A}), ("GET", "/admin/audit-logs", None, {A}), ("POST", "/admin/expire-reservations", None, {A}),
]


@pytest.mark.parametrize("method,path,body,allowed", MATRIX, ids=[f"{m} {p}" for m, p, _, _ in MATRIX])
def test_role_matrix(api, w, method, path, body, allowed):
    for user in (A, CM, SM, V):
        r = api.call(method, path, body, user=user)
        if user in allowed:
            assert r.status not in (401, 403), f"{user} should pass the role gate on {method} {path}, got {r.status}"
        else:
            assert r.status == 403, f"{user} must be forbidden on {method} {path}, got {r.status}"
    assert api.call(method, path, body).status == 401   # anonymous


# ---------------------------------------------------------------- IDOR / object-level access
def test_volunteers_cannot_touch_each_others_claims(api, w):
    b = claim(api, w, "vol0").json
    rid, did = b["reservation"]["id"], b["delivery"]["id"]
    for method, path in [("GET", f"/reservations/{rid}"), ("POST", f"/reservations/{rid}/cancel"), ("GET", f"/deliveries/{did}"),
                         ("POST", f"/deliveries/{did}/pickup"), ("POST", f"/deliveries/{did}/transit"), ("POST", f"/deliveries/{did}/deliver")]:
        assert api.call(method, path, {} if method == "POST" else None, user="vol1").status == 404, f"{method} {path}"
    assert api.get("/deliveries", "vol1").json["items"] == [] and api.get("/reservations", "vol1").json["items"] == []
    assert api.post(f"/deliveries/{did}/pickup", user="vol0").status == 200
    assert api.get(f"/reservations/{rid}", "vol0").status == 200


def test_unrelated_managers_cannot_see_other_places_logistics(api, w):
    b = claim(api, w, "vol0").json
    did, rid = b["delivery"]["id"], b["reservation"]["id"]
    assert api.get(f"/deliveries/{did}", "sm2").status == 404 and api.get(f"/deliveries/{did}", "cm2").status == 404
    assert api.get(f"/reservations/{rid}", "sm2").status == 404
    assert api.get("/deliveries", "sm2").json["items"] == []
    assert api.get(f"/deliveries/{did}", "sm1").status == 200 and api.get(f"/deliveries/{did}", "cm1").status == 200
    assert api.post(f"/deliveries/{did}/receipt", {"received_qty": 1}, "sm2").status == 404      # not theirs: 404 before any state check
    assert api.post(f"/deliveries/{did}/pickup", user="sm1").status == 403                     # theirs but not their role


def test_managers_are_scoped_to_their_own_records(api, w):
    assert api.get(f"/donations/{w.d1['id']}", "cm2").status == 404
    assert api.post(f"/donations/{w.d1['id']}/stock", {"delta": 5, "reason": "x"}, "cm2").status == 404
    assert api.post(f"/donations/{w.d1['id']}/inspection", {"outcome": "good"}, "cm2").status == 404
    assert api.get(f"/matching/donations/{w.d1['id']}", "cm2").status == 404
    assert api.post("/donations", {"centre_id": w.c1["id"], "category": "socks", "quantity": 1, "condition": "good"}, "cm2").status == 403
    assert [d["id"] for d in api.get("/donations", "cm2").json["items"]] == [w.d2["id"]]
    assert api.get(f"/requests/{w.r1['id']}", "sm2").status == 404
    assert api.put(f"/requests/{w.r1['id']}", {"urgency": "low"}, "sm2").status == 404
    assert api.post(f"/requests/{w.r1['id']}/cancel", user="sm2").status == 404
    assert api.get(f"/matching/requests/{w.r1['id']}", "sm2").status == 404
    assert api.post("/requests", {"shelter_id": w.s1["id"], "category": "socks", "quantity": 1, "urgency": "low"}, "sm2").status == 403
    assert [r["id"] for r in api.get("/requests", "sm2").json["items"]] == [w.r2["id"]]
    assert api.put(f"/shelters/{w.s1['id']}", {"capacity": 5}, "sm2").status == 403
    assert api.get(f"/donations/{w.d1['id']}", "cm1").status == 200


def test_volunteers_and_centres_only_see_open_requests(api, w):
    api.post(f"/requests/{w.r1['id']}/cancel", user="sm1")
    for u in ("vol0", "cm2"):
        assert api.get(f"/requests/{w.r1['id']}", u).status == 404
        assert w.r1["id"] not in [r["id"] for r in api.get("/requests", u).json["items"]]
    assert api.get(f"/requests/{w.r2['id']}", "vol0").status == 200
    assert api.get(f"/requests/{w.r1['id']}", "sm1").status == 200


def test_contact_details_are_not_exposed_to_strangers(api, w):
    assert "contact_phone" not in api.get(f"/centres/{w.c1['id']}", "vol0").json
    assert "contact_phone" not in api.get("/shelters", "cm1").json["items"][0]
    assert api.get(f"/centres/{w.c1['id']}", "cm1").json["contact_phone"]
    assert api.get(f"/shelters/{w.s1['id']}", "sm1").json["contact_phone"] and "contact_phone" not in api.get(f"/shelters/{w.s2['id']}", "sm1").json
    d = claim(api, w, "vol0").json["delivery"]["id"]
    detail = api.get(f"/deliveries/{d}", "vol0").json                # assigned volunteer gets contacts for the handover
    assert detail["centre"]["contact_phone"] and detail["shelter"]["contact_phone"]
    opp = api.get("/opportunities", "vol1").json["items"]
    assert all("contact_phone" not in o["centre"] and "contact_phone" not in o["shelter"] for o in opp)


def test_reservation_responses_do_not_leak_idempotency_keys(api, w):
    r = claim(api, w, "vol0", key="super-secret-key-1")
    assert "super-secret-key-1" not in r.text
    assert "super-secret-key-1" not in api.get("/reservations", "vol0").text and "super-secret-key-1" not in api.get("/reservations", "adm").text


def test_users_list_is_admin_only_and_hides_nothing_sensitive(api, w):
    assert api.get("/users", "cm1").status == 403
    rows = api.get("/users", "adm", query={"role": "VOLUNTEER"}).json["items"]
    assert rows and all(u["role"] == "VOLUNTEER" for u in rows)
    assert all(not ({"password", "token", "refresh_token"} & set(u)) for u in rows)


# ---------------------------------------------------------------- input validation & limits
@pytest.mark.parametrize("path,body,user", [
    ("/donations", {"centre_id": "c", "category": "socks", "quantity": 1, "condition": "good", "is_seed": True}, "adm"),
    ("/donations", {"centre_id": "c", "category": "socks", "quantity": 1, "condition": "good", "qty_available": 9999}, "adm"),
    ("/requests", {"shelter_id": "s", "category": "socks", "quantity": 1, "urgency": "low", "qty_open": 999, "status": "fulfilled"}, "adm"),
    ("/reservations", {"donation_id": "d", "request_id": "r", "qty": 1, "volunteer_id": "vol9"}, "vol0"),
    ("/centres", {"name": "n", "is_seed": True}, "adm"),
    ("/users", {"id": "abc", "name": "n", "email": "a@b.co", "role": "VOLUNTEER", "active": True, "is_seed": True}, "adm"),
])
def test_mass_assignment_is_rejected(api, w, path, body, user):
    r = api.post(path, body, user, headers={"Idempotency-Key": "key-12345678"})
    assert r.status == 422 and r.json["error"]["code"] == "validation_error" and r.json["error"]["details"]["unknown_fields"]


def test_body_limits_and_malformed_input(api, w):
    assert api.call("POST", "/requests", user="sm1", raw="x" * 3000).status == 413             # max_body_bytes=2048 in fixture
    assert api.call("POST", "/requests", user="sm1", raw='{"quantity": ').status == 400
    assert api.call("POST", "/requests", user="sm1", raw="[1,2]").status == 422
    assert api.call("POST", "/requests", user="sm1", raw="null").status == 422
    assert api.call("POST", "/requests", {"a": 1}, user="sm1", ctype="text/plain").status == 415
    assert api.call("POST", "/requests", user="sm1", raw="[" * 5000).status in (400, 413)       # deep nesting must not crash the server
    assert api.call("POST", "/requests", user="sm1", raw="\xff" * 10).status in (400, 422)


@pytest.mark.parametrize("bad", [dict(quantity=0), dict(quantity=-3), dict(quantity=1.5), dict(quantity="8"), dict(quantity=10**9),
                                 dict(urgency="asap"), dict(category="weapons"), dict(shelter_id=["x"]), dict(notes="n" * 600)])
def test_request_validation_errors_are_422(api, w, bad):
    body = {**dict(shelter_id=w.s1["id"], category="blankets", quantity=5, urgency="high"), **bad}
    r = api.post("/requests", body, "sm1")
    assert r.status == 422 and "Traceback" not in r.text


def test_donation_validation_and_unsafe_items(api, w):
    base = dict(centre_id=w.c1["id"], category="socks", quantity=5, condition="good")
    assert api.post("/donations", base, "cm1").status == 201
    assert api.post("/donations", {k: v for k, v in base.items() if k != "centre_id"}, "cm1").status == 201     # defaults to own centre
    r = api.post("/donations", {**base, "condition": "damaged"}, "cm1")
    assert r.status == 422 and "unsafe" in r.json["error"]["message"].lower()
    assert api.post("/donations", {**base, "quantity": -1}, "cm1").status == 422
    assert api.post("/donations", {**base, "image_keys": ["a"] * 9}, "cm1").status == 422


def test_routing_errors(api, w):
    assert api.get("/nope", "adm").status == 404
    r = api.call("DELETE", "/donations", user="adm")
    assert r.status == 405 and "GET" in r.headers["Allow"]
    assert api.get("/donations/../../etc/passwd", "adm").status == 404
    assert api.get("/donations/" + "a" * 200, "adm").status == 404
    assert api.get("/donations/x%00y", "adm").status == 404
    assert api.get("/donations/", "adm").status == 200            # trailing slash tolerated


def test_pagination_rules(api, w):
    for _ in range(7):
        api.post("/donations", {"centre_id": w.c1["id"], "category": "socks", "quantity": 1, "condition": "good"}, "cm1")
    seen, cursor, pages = [], None, 0
    while True:
        r = api.get("/donations", "cm1", query={"limit": "3", **({"cursor": cursor} if cursor else {})}).json
        seen += [d["id"] for d in r["items"]]; pages += 1; cursor = r["next_cursor"]
        if not cursor:
            break
    assert len(seen) == len(set(seen)) == 8 and pages == 3
    for q in ({"limit": "0"}, {"limit": "101"}, {"limit": "abc"}, {"limit": "-1"}, {"cursor": "!!!"}, {"cursor": "LTE="}, {"limit": "1" * 50}):
        assert api.get("/donations", "cm1", query=q).status == 422, q
    assert api.get("/donations", "cm1", query={"centre_id": "x" * 500}).status == 422


# ---------------------------------------------------------------- safe errors / headers / CORS
def test_unexpected_errors_never_leak_internals(api, w, monkeypatch, caplog):
    def boom(*a, **k): raise RuntimeError("db password=hunter2 host=10.0.0.5")
    monkeypatch.setattr(inventory, "list_donations", boom)
    r = api.get("/donations", "adm")
    assert r.status == 500 and r.json["error"] == {"code": "internal_error", "message": "Something went wrong. Please try again."}
    assert "hunter2" not in r.text and "10.0.0.5" not in r.text and "RuntimeError" not in r.text and r.json["request_id"]
    assert "hunter2" in caplog.text                                  # ...but it IS logged for operators, with the request id
    assert r.json["request_id"] in caplog.text


def test_tokens_and_bodies_are_never_logged(api, w, caplog):
    import logging
    caplog.set_level(logging.DEBUG)
    tok = api.token("adm")
    api.call("POST", "/auth/demo-login", {"user_id": "adm"})
    api.call("GET", "/me", token=tok)
    assert tok not in caplog.text and "access_token" not in caplog.text


def test_security_headers_and_cors(api, w):
    r = api.get("/me", "adm", headers={"Origin": "http://localhost:5173"})
    assert r.headers["Cache-Control"] == "no-store" and r.headers["X-Content-Type-Options"] == "nosniff" and r.headers["X-Request-Id"]
    assert r.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"
    assert "Access-Control-Allow-Origin" not in api.get("/me", "adm", headers={"Origin": "https://evil.example"}).headers
    pre = api.call("OPTIONS", "/donations", headers={"Origin": "http://localhost:5173"})
    assert pre.status == 204 and "Authorization" in pre.headers["Access-Control-Allow-Headers"]
    assert api.call("OPTIONS", "/nope").status == 404


def test_managers_without_scope_are_rejected_and_roles_need_scope(api, w):
    # regression: a scope-less manager must never fall through to an unscoped "list everything" query
    assert api.put("/users/vol5/role", {"role": "CENTRE_MANAGER"}, "adm").status == 422
    assert api.put("/users/vol5/role", {"role": "SHELTER_MANAGER", "shelter_id": "nope"}, "adm").status == 422
    seed_user(api.deps.ctx.store, "broken-cm", "centre_manager")                 # legacy/bad data: no centre_id
    seed_user(api.deps.ctx.store, "broken-sm", "shelter_manager")
    for u in ("broken-cm", "broken-sm"):
        assert api.get("/donations", u).status == 403 and api.get("/requests", u).status == 403
    with pytest.raises(Exception):
        inventory.list_donations(api.deps.ctx, Actor("x", "centre_manager"))
    ok = api.put("/users/vol5/role", {"role": "CENTRE_MANAGER", "centre_id": w.c1["id"]}, "adm")
    assert ok.status == 200 and ok.json["centre_id"] == w.c1["id"] and ok.json.get("shelter_id") is None
    assert [d["id"] for d in api.get("/donations", "vol5").json["items"]] == [w.d1["id"]]
    back = api.put("/users/vol5/role", {"role": "VOLUNTEER", "centre_id": w.c1["id"]}, "adm").json
    assert back.get("centre_id") is None                                          # stale scope is cleared on role change
