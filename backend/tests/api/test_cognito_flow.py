"""Cognito mode: real RS256 verification + self-registration + the register/confirm/login proxy endpoints."""
import time

import jwt
import pytest
from botocore.exceptions import ClientError

from src.api.app import build_deps
from src.auth.cognito_idp import CognitoIdp
from src.auth.tokens import CognitoVerifier, JwksCache
from src.config import Config
from src.repositories.memory import MemoryStore
from tests.api.conftest import Api, seed_user
from tests.unit.test_jwt import CLIENT, ISS, KEY, POOL, REGION, jwks_for, mint


class FakeIdp:
    def __init__(self): self.calls = []

    def sign_up(self, email, password, name): self.calls.append(("sign_up", email, name))
    def confirm(self, email, code): self.calls.append(("confirm", email, code))
    def login(self, email, password):
        self.calls.append(("login", email))
        return {"access_token": "AT", "refresh_token": "RT", "expires_in": 3600, "token_type": "Bearer"}
    def refresh(self, rt): self.calls.append(("refresh",)); return {"access_token": "AT2", "expires_in": 3600, "token_type": "Bearer"}
    def sign_out(self, token): self.calls.append(("sign_out", token))


def cognito_api(self_registration=True, idp="fake"):
    cfg = Config(app_env="production", cognito_user_pool_id=POOL, cognito_client_id=CLIENT, aws_region=REGION, self_registration=self_registration)
    ver = CognitoVerifier(REGION, POOL, CLIENT, JwksCache("https://x/jwks", fetch=lambda u: jwks_for(("kid1", KEY))))
    api = Api(build_deps(cfg, store=MemoryStore(), verifier=ver, idp=FakeIdp() if idp == "fake" else None))
    return api


def test_first_login_provisions_a_volunteer_even_if_the_token_claims_otherwise():
    api = cognito_api()
    tok = mint(sub="new-sub-1", username="new-sub-1", **{"cognito:groups": ["admins"], "custom:role": "NGO_ADMIN", "scope": "aws.cognito.signin.user.admin"})
    me = api.get("/me", token=tok).json
    assert me["role"] == "VOLUNTEER" and me["id"] == "new-sub-1"
    assert api.get("/admin/analytics", token=tok).status == 403
    assert api.deps.ctx.store.get("users", "new-sub-1")["role"] == "volunteer"


def test_admin_assigned_role_comes_from_the_database():
    api = cognito_api()
    seed_user(api.deps.ctx.store, "boss-sub", "admin", is_seed=False)
    boss = mint(sub="boss-sub", username="boss-sub")
    api.get("/me", token=mint(sub="worker-sub", username="worker-sub"))
    assert api.get("/admin/analytics", token=boss).status == 200
    assert api.put("/users/worker-sub/role", {"role": "SHELTER_MANAGER"}, token=boss).status == 422           # needs a shelter
    shelter = api.deps.ctx.store.create("shelters", {"id": "shl_1", "name": "S", "lat": 1, "lng": 1})
    assert api.put("/users/worker-sub/role", {"role": "SHELTER_MANAGER", "shelter_id": "shl_1"}, token=boss).json["role"] == "SHELTER_MANAGER"
    assert api.get("/requests", token=mint(sub="worker-sub", username="worker-sub")).status == 200          # role now read from the DB


def test_unprovisioned_accounts_rejected_when_self_registration_is_off():
    api = cognito_api(self_registration=False)
    r = api.get("/me", token=mint(sub="stranger"))
    assert r.status == 403 and api.deps.ctx.store.get("users", "stranger") is None


def test_cognito_mode_rejects_bad_tokens_end_to_end():
    api = cognito_api()
    for tok in (mint(exp=int(time.time()) - 900), mint(client_id="other"), mint(token_use="id"), mint(iss="https://evil/x"), "garbage"):
        assert api.get("/me", token=tok).status == 401
    assert api.get("/me", token=mint(exp=int(time.time()) - 900)).json["error"]["code"] == "token_expired"


def test_concurrent_first_requests_create_one_profile():
    import threading
    api = cognito_api()
    tok, out = mint(sub="racer-1", username="racer-1"), []
    ts = [threading.Thread(target=lambda: out.append(api.get("/me", token=tok).status)) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert out == [200] * 8 and len([u for u in api.deps.ctx.store.scan("users") if u["id"] == "racer-1"]) == 1


# ------------------------------------------------------------- register / login proxy
def test_register_confirm_login_refresh_logout():
    api = cognito_api()
    r = api.post("/auth/register", {"email": "New@Example.com", "password": "S0me-Passw0rd!", "name": "Nia"})
    assert r.status == 202 and api.deps.idp.calls[-1] == ("sign_up", "new@example.com", "Nia")
    assert api.post("/auth/confirm", {"email": "new@example.com", "code": "123456"}).status == 200
    lg = api.post("/auth/login", {"email": "new@example.com", "password": "S0me-Passw0rd!"}).json
    assert lg["access_token"] == "AT" and lg["token_type"] == "Bearer"
    assert api.post("/auth/refresh", {"refresh_token": "RT"}).json["access_token"] == "AT2"
    tok = mint(sub="u-out", username="u-out")
    assert api.post("/auth/logout", token=tok).status == 200 and api.deps.idp.calls[-1] == ("sign_out", tok)
    assert api.post("/auth/logout").status == 401


@pytest.mark.parametrize("path,body", [
    ("/auth/register", {"email": "not-an-email", "password": "S0me-Passw0rd!", "name": "x"}),
    ("/auth/register", {"email": "a@b.co", "password": "short", "name": "x"}),
    ("/auth/register", {"email": "a@b.co", "password": "x" * 200, "name": "x"}),
    ("/auth/register", {"email": "a@b.co", "password": "S0me-Passw0rd!", "name": ""}),
    ("/auth/register", {"email": "a@b.co", "password": "S0me-Passw0rd!", "name": "x", "role": "NGO_ADMIN"}),
    ("/auth/login", {"email": "a@b.co"}), ("/auth/login", {"email": 5, "password": "x"}), ("/auth/confirm", {"email": "a@b.co", "code": ""}),
])
def test_auth_input_validation(path, body):
    assert cognito_api().post(path, body).status == 422


def test_auth_endpoints_404_without_idp(api):
    for path, body in [("/auth/register", {"email": "a@b.co", "password": "S0me-Passw0rd!", "name": "x"}), ("/auth/login", {"email": "a@b.co", "password": "x"})]:
        assert api.post(path, body).status == 404


class RaisingClient:
    def __init__(self, code): self.code = code
    def _raise(self, **kw): raise ClientError({"Error": {"Code": self.code, "Message": "internal detail arn:aws:secret"}}, "op")
    sign_up = confirm_sign_up = initiate_auth = global_sign_out = _raise


@pytest.mark.parametrize("code,status", [("NotAuthorizedException", 401), ("UserNotFoundException", 401), ("UserNotConfirmedException", 401),
                                         ("TooManyRequestsException", 429), ("InternalErrorException", 503), ("SomethingNew", 503)])
def test_cognito_login_errors_are_safe_and_non_enumerating(code, status):
    api = cognito_api()
    api.deps.idp = CognitoIdp(REGION, CLIENT, client=RaisingClient(code))
    r = api.post("/auth/login", {"email": "a@b.co", "password": "whatever1"})
    assert r.status == status and "arn:aws" not in r.text and "internal detail" not in r.text
    if status == 401:
        assert r.json["error"]["message"] == "Incorrect email or password"       # identical for unknown user / bad password / unconfirmed


def test_register_existing_email_looks_identical_to_success():
    api = cognito_api()
    api.deps.idp = CognitoIdp(REGION, CLIENT, client=RaisingClient("UsernameExistsException"))
    r = api.post("/auth/register", {"email": "taken@example.com", "password": "S0me-Passw0rd!", "name": "x"})
    assert r.status == 202 and "confirmation code" in r.json["message"]
    api.deps.idp = CognitoIdp(REGION, CLIENT, client=RaisingClient("InvalidPasswordException"))
    assert api.post("/auth/register", {"email": "a@b.co", "password": "S0me-Passw0rd!", "name": "x"}).status == 422
