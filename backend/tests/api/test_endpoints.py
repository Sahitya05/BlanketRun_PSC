import json
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest

from src.seed import seed
from tests.api.conftest import claim


def test_hackathon_workflow_end_to_end_over_http(api):
    """Admin creates centre+shelter; centre registers 10 blankets; shelter requests 8; matching recommends; volunteer claims,
    collects, delivers; shelter confirms; admin analytics reflect the delivery. Every step is a real API call by the right role."""
    st = api.deps.ctx.store
    from tests.api.conftest import seed_user
    for id, role in [("adm", "admin"), ("vol0", "volunteer")]:
        seed_user(st, id, role)
    c = api.post("/centres", dict(name="Warm Hub", address="1 Rd", city="Vellore", lat=12.9714, lng=79.1389, contact_name="A", contact_phone="+91 00000 00001"), "adm")
    s = api.post("/shelters", dict(name="Night Shelter", address="2 Rd", city="Vellore", lat=12.95, lng=79.14, contact_name="B", contact_phone="+91 00000 00002"), "adm")
    assert (c.status, s.status) == (201, 201)
    seed_user(st, "cm", "centre_manager", centre_id=c.json["id"]); seed_user(st, "sm", "shelter_manager", shelter_id=s.json["id"])

    don = api.post("/donations", dict(category="blankets", quantity=10, condition="new"), "cm")
    req = api.post("/requests", dict(category="blankets", quantity=8, urgency="critical", notes="cold snap"), "sm")
    assert (don.status, req.status) == (201, 201) and don.json["qty_available"] == 10 and req.json["status"] == "open"

    top = api.get(f"/matching/requests/{req.json['id']}", "sm").json["items"][0]
    assert top["donation_id"] == don.json["id"] and top["suggested_qty"] == 8 and top["score"] > 60
    assert {f["name"] for f in top["factors"]} == {"Urgency", "Distance", "Availability", "Request age"} and all(f["explanation"] for f in top["factors"])
    opp = api.get("/opportunities", "vol0").json["items"][0]
    assert opp["centre"]["name"] == "Warm Hub" and opp["shelter"]["name"] == "Night Shelter"

    cl = api.post("/reservations", {"donation_id": opp["donation_id"], "request_id": opp["request_id"], "qty": opp["suggested_qty"]}, "vol0", headers={"Idempotency-Key": "demo-claim-0001"})
    assert cl.status == 201 and cl.json["reservation"]["status"] == "active"
    did = cl.json["delivery"]["id"]
    assert api.get(f"/donations/{don.json['id']}", "cm").json["qty_available"] == 2                  # atomically reserved
    assert api.get("/opportunities", "vol0").json["items"] == []
    for step, status in [("pickup", "pickup_confirmed"), ("transit", "in_transit"), ("deliver", "delivered")]:
        r = api.post(f"/deliveries/{did}/{step}", user="vol0")
        assert r.status == 200 and r.json["status"] == status
    rec = api.post(f"/deliveries/{did}/receipt", {"received_qty": 8, "note": "all good"}, "sm")
    assert rec.json["receipt_status"] == "confirmed"

    a = api.get("/admin/analytics", "adm").json
    assert a["inventory"]["delivered"] == 8 and a["inventory"]["available"] == 2 and a["inventory"]["reserved"] == 0
    assert a["shelters"]["served"] == 1 and a["requests"]["unfulfilled_demand"] == 0 and a["deliveries"]["completion_rate"] == 1.0
    assert a["by_category"]["blankets"]["delivered"] == 8 and a["data_source"]["seed_records"] == 0
    actions = [l["action"] for l in api.get("/admin/audit-logs", "adm", query={"entity_type": "delivery", "entity_id": did}).json["items"]]
    assert actions == ["receipt_confirmed", "delivered", "in_transit", "pickup_confirmed"]


def test_claim_requires_idempotency_key_and_replays(api, w):
    body = {"donation_id": w.d1["id"], "request_id": w.r1["id"], "qty": 8}
    assert api.post("/reservations", body, "vol0").status == 400
    a = api.post("/reservations", body, "vol0", headers={"Idempotency-Key": "retry-key-0001"})
    b = api.post("/reservations", body, "vol0", headers={"Idempotency-Key": "retry-key-0001"})
    assert (a.status, b.status) == (201, 200) and b.json["replayed"] and a.json["reservation"]["id"] == b.json["reservation"]["id"]
    assert api.get(f"/donations/{w.d1['id']}", "cm1").json["qty_reserved"] == 8
    assert api.post("/reservations", {**body, "qty": 3}, "vol0", headers={"Idempotency-Key": "retry-key-0001"}).status == 409


@pytest.mark.parametrize("qty,status", [(0, 422), (-1, 422), (2.5, 422), ("8", 422), (9, 409), (None, 422)])
def test_claim_quantity_validation(api, w, qty, status):
    r = api.post("/reservations", {"donation_id": w.d1["id"], "request_id": w.r1["id"], "qty": qty}, "vol0", headers={"Idempotency-Key": "key-12345678"})
    assert r.status == status and api.get(f"/donations/{w.d1['id']}", "cm1").json["qty_available"] == 10


def test_ten_simultaneous_api_claims_exactly_one_wins(api, w):
    big = api.post("/requests", {"category": "blankets", "quantity": 10, "urgency": "high"}, "sm1").json
    def go(i):
        return claim(api, w, f"vol{i}", qty=10, key=f"concurrent-{i:04d}", request=big).status
    barrier = threading.Barrier(10)
    def worker(i):
        barrier.wait()
        return go(i)
    with ThreadPoolExecutor(10) as ex:
        codes = list(ex.map(worker, range(10)))
    assert sorted(codes) == [201] + [409] * 9
    d = api.get(f"/donations/{w.d1['id']}", "cm1").json
    assert (d["qty_available"], d["qty_reserved"]) == (0, 10)


def test_cancel_and_expiry_release_stock_via_api(api, w):
    b = claim(api, w, "vol0").json
    assert api.post(f"/reservations/{b['reservation']['id']}/cancel", {"reason": "no transport"}, "vol0").json["status"] == "cancelled"
    assert api.get(f"/donations/{w.d1['id']}", "cm1").json["qty_available"] == 10
    claim(api, w, "vol1")
    api.deps.ctx.clock.advance(minutes=61)
    assert api.post("/admin/expire-reservations", user="adm").json["expired"]
    assert api.get(f"/donations/{w.d1['id']}", "cm1").json["qty_available"] == 10
    assert api.get("/reservations", "vol1", query={"status": "expired"}).json["items"]


def test_delivery_transitions_and_receipt_rules_via_api(api, w):
    did = claim(api, w, "vol0").json["delivery"]["id"]
    assert api.post(f"/deliveries/{did}/deliver", user="vol0").status == 409           # cannot skip steps
    assert api.post(f"/deliveries/{did}/pickup", user="vol0").status == 200
    assert api.post(f"/deliveries/{did}/pickup", user="vol0").status == 200            # idempotent
    api.post(f"/deliveries/{did}/transit", user="vol0"); api.post(f"/deliveries/{did}/deliver", user="vol0")
    assert api.post(f"/deliveries/{did}/receipt", {"received_qty": 99}, "sm1").status == 422
    d = api.post(f"/deliveries/{did}/receipt", {"received_qty": 6, "note": "2 missing"}, "sm1").json
    assert d["receipt_status"] == "discrepancy"
    assert api.get("/admin/analytics", "adm").json["deliveries"]["receipt_discrepancies"] == 1
    assert api.get("/deliveries", "vol0", query={"status": "delivered"}).json["items"][0]["id"] == did


def test_inventory_endpoints(api, w):
    did = w.d1["id"]
    assert api.post(f"/donations/{did}/stock", {"delta": 5, "reason": "new batch"}, "cm1").json["qty_available"] == 15
    assert api.post(f"/donations/{did}/stock", {"delta": -99, "reason": "oops"}, "cm1").status == 409
    held = api.post("/donations", {"category": "socks", "quantity": 4, "condition": "needs_inspection"}, "cm1").json
    assert held["distributable"] is False
    assert api.get(f"/matching/donations/{held['id']}", "cm1").json["items"] == []
    assert api.post(f"/donations/{held['id']}/inspection", {"outcome": "good"}, "cm1").json["distributable"] is True
    assert api.post(f"/donations/{held['id']}/inspection", {"outcome": "good"}, "cm1").status == 409
    assert api.get(f"/matching/donations/{did}", "cm1").json["items"][0]["request_id"] == w.r1["id"]


def test_request_endpoints(api, w):
    rid = w.r1["id"]
    assert api.put(f"/requests/{rid}", {"urgency": "low", "quantity": 12}, "sm1").json["qty_needed"] == 12
    assert api.put(f"/requests/{rid}", {"status": "fulfilled"}, "sm1").status == 422
    assert api.post(f"/requests/{rid}/cancel", user="sm1").json["status"] == "cancelled"
    assert api.get("/requests", "adm", query={"status": "cancelled"}).json["items"][0]["id"] == rid


def test_approval_flow_via_api(api, w):
    import dataclasses
    api.deps.ctx.config = dataclasses.replace(api.deps.ctx.config, require_request_approval=True)
    r = api.post("/requests", {"category": "blankets", "quantity": 3, "urgency": "low"}, "sm1").json
    assert r["status"] == "pending_approval" and api.get(f"/matching/requests/{r['id']}", "sm1").json["items"] == []
    assert api.post(f"/requests/{r['id']}/approve", user="sm1").status == 403
    assert api.post(f"/requests/{r['id']}/approve", user="adm").json["status"] == "open"


def test_profile_and_shelter_updates(api, w):
    assert api.put("/me", {"name": "  New Name "}, "vol0").json["name"] == "New Name"
    assert api.put("/me", {"name": ""}, "vol0").status == 422
    assert api.put(f"/shelters/{w.s1['id']}", {"capacity": 55}, "sm1").json["capacity"] == 55
    assert api.put(f"/shelters/{w.s1['id']}", {"lat": 500}, "sm1").status == 422
    assert api.put("/shelters/missing", {}, "adm").status == 404
    u = api.post("/users", {"id": "cog-sub-1", "name": "Pre", "email": "Pre@Demo.Invalid", "role": "NGO_ADMIN"}, "adm")
    assert u.status == 201 and u.json["role"] == "NGO_ADMIN" and u.json["email"] == "pre@demo.invalid"
    assert api.post("/users", {"id": "cog-sub-1", "name": "Pre", "email": "p@d.co", "role": "VOLUNTEER"}, "adm").status == 409
    assert api.post("/users", {"id": "../x", "name": "Pre", "email": "p@d.co", "role": "VOLUNTEER"}, "adm").status == 422


# ------------------------------------------------------------------------ analytics
def test_analytics_separates_seed_from_real_and_validates_source(api):
    now = api.deps.ctx.clock.now()
    seed(api.deps.ctx.store, api.deps.ctx.config, now=now)                      # fictional demo data (flagged is_seed)
    c = api.post("/centres", dict(name="Real Centre", address="1 Rd", city="Vellore", lat=12.97, lng=79.13, contact_name="R", contact_phone="+91 00000 00009"), "u_admin").json
    api.post("/donations", dict(centre_id=c["id"], category="blankets", quantity=20, condition="good"), "u_admin")   # one REAL donation
    a_all, a_real, a_seed = (api.get("/admin/analytics", "u_admin", query={"source": s}).json for s in ("all", "real", "seed"))
    assert a_real["inventory"]["total_donated"] == 20 and a_real["inventory"]["available"] == 20 and a_real["deliveries"]["by_status"] == {}
    assert a_real["shelters"]["registered"] == 0 and a_real["deliveries"]["completion_rate"] is None       # no fabricated figures
    assert a_seed["data_source"]["seed_records"] > 0 and a_real["data_source"]["real_records"] == 1
    assert a_all["inventory"]["total_donated"] == 20 + a_seed["inventory"]["total_donated"]
    assert a_seed["shelters"]["registered"] == 5 and a_seed["volunteers"]["registered"] == 10
    assert a_seed["deliveries"]["by_status"]["delivered"] >= 3 and 0 < a_seed["deliveries"]["completion_rate"] <= 1
    assert len(a_seed["monthly"]) >= 2 and all(m["month"] for m in a_seed["monthly"])
    assert a_seed["requests"]["urgent"] and a_seed["inventory"]["awaiting_inspection"] > 0
    assert api.get("/admin/analytics", "u_admin", query={"source": "bogus"}).status == 422
    assert api.get("/admin/analytics", "u_centre0").status == 403


def test_deliveries_pagination_over_seeded_history(api):
    seed(api.deps.ctx.store, api.deps.ctx.config, now=api.deps.ctx.clock.now())
    total = len(api.deps.ctx.store.scan("deliveries"))
    ids, cursor = [], None
    while True:
        page = api.get("/deliveries", "u_admin", query={"limit": "4", **({"cursor": cursor} if cursor else {})}).json
        ids += [d["id"] for d in page["items"]]; cursor = page["next_cursor"]
        if not cursor:
            break
    assert len(ids) == len(set(ids)) == total


# ------------------------------------------------------------------------ Lambda entry point
def test_lambda_handler_routes_api_events_and_scheduled_sweeps(api, w, monkeypatch):
    import src.handlers.api as h
    monkeypatch.setattr(h, "_deps", api.deps)
    ev = {"httpMethod": "GET", "path": "/health", "headers": {}}
    assert json.loads(h.lambda_handler(ev)["body"]) == {"status": "ok"}
    claim(api, w, "vol0")
    api.deps.ctx.clock.advance(minutes=90)
    assert len(h.lambda_handler({"source": "aws.events", "detail-type": "Scheduled Event"})["expired"]) == 1
    # an API request cannot trigger the sweep by pretending to be a scheduled event
    spoof = {"httpMethod": "POST", "path": "/admin/expire-reservations", "headers": {}, "source": "aws.events"}
    assert json.loads(h.lambda_handler(spoof)["body"])["error"]["code"] == "unauthenticated"


# ------------------------------------------------------------------------ real HTTP server
def test_local_server_over_real_http(api, w):
    from http.server import ThreadingHTTPServer
    from src.local_server import make_handler
    srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(api.deps))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"

    def http(method, path, body=None, token=None):
        req = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")
    try:
        assert http("GET", "/health") == (200, {"status": "ok"})
        assert http("GET", "/me")[0] == 401
        _, login = http("POST", "/auth/demo-login", {"user_id": "adm"})
        assert http("GET", "/admin/analytics", token=login["access_token"])[0] == 200
        assert http("GET", "/admin/analytics", token=http("POST", "/auth/demo-login", {"user_id": "vol0"})[1]["access_token"])[0] == 403
        assert http("POST", "/requests", {"x": "y" * 5000}, login["access_token"])[0] == 413       # oversized body never buffered/parsed
    finally:
        srv.shutdown()
