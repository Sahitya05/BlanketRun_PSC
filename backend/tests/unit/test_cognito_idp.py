import pytest
from botocore.exceptions import ClientError

from src.auth.cognito_idp import CognitoIdp
from src.utils.errors import Unauthenticated, ValidationError


class Fake:
    def __init__(self, **responses): self.r, self.calls = responses, []
    def _do(self, name):
        def fn(**kw):
            self.calls.append((name, kw))
            out = self.r[name]
            if isinstance(out, Exception):
                raise out
            return out
        return fn
    def __getattr__(self, n): return self._do(n)


def err(code): return ClientError({"Error": {"Code": code, "Message": "m"}}, "op")


AUTH = {"AuthenticationResult": {"AccessToken": "AT", "RefreshToken": "RT", "IdToken": "IT", "ExpiresIn": 3600}}


def test_login_returns_access_and_refresh_but_not_the_id_token():
    f = Fake(initiate_auth=AUTH)
    out = CognitoIdp("ap-south-1", "cid", client=f).login("a@b.co", "pw")
    assert out == {"access_token": "AT", "refresh_token": "RT", "expires_in": 3600, "token_type": "Bearer"}
    name, kw = f.calls[0]
    assert kw["AuthFlow"] == "USER_PASSWORD_AUTH" and kw["ClientId"] == "cid" and "ClientSecret" not in str(kw)


def test_login_challenge_is_reported_not_crashed():
    with pytest.raises(Unauthenticated) as e:
        CognitoIdp("r", "cid", client=Fake(initiate_auth={"ChallengeName": "SMS_MFA"})).login("a@b.co", "pw")
    assert e.value.code == "challenge_required"


def test_refresh_success_and_failure():
    assert CognitoIdp("r", "c", client=Fake(initiate_auth={"AuthenticationResult": {"AccessToken": "A2", "ExpiresIn": 60}})).refresh("RT")["access_token"] == "A2"
    with pytest.raises(Unauthenticated):
        CognitoIdp("r", "c", client=Fake(initiate_auth=err("NotAuthorizedException"))).refresh("bad")


def test_sign_up_confirm_sign_out_paths():
    f = Fake(sign_up={"UserSub": "x"}, confirm_sign_up={}, global_sign_out={})
    idp = CognitoIdp("r", "c", client=f)
    idp.sign_up("a@b.co", "pw12345678", "Ann"); idp.confirm("a@b.co", "123456"); idp.sign_out("AT")
    assert [c[0] for c in f.calls] == ["sign_up", "confirm_sign_up", "global_sign_out"]
    assert {"Name": "email", "Value": "a@b.co"} in f.calls[0][1]["UserAttributes"]
    with pytest.raises(ValidationError):
        CognitoIdp("r", "c", client=Fake(confirm_sign_up=err("CodeMismatchException"))).confirm("a@b.co", "000000")
    with pytest.raises(ValidationError):
        CognitoIdp("r", "c", client=Fake(confirm_sign_up=err("InvalidParameterException"))).confirm("a@b.co", "000000")
    with pytest.raises(ValidationError):
        CognitoIdp("r", "c", client=Fake(sign_up=err("InvalidParameterException"))).sign_up("bad", "pw12345678", "x")
    CognitoIdp("r", "c", client=Fake(global_sign_out=err("NotAuthorizedException"))).sign_out("expired")   # logout of a dead session is fine
    with pytest.raises(Unauthenticated):
        CognitoIdp("r", "c", client=Fake(initiate_auth=err("InvalidParameterException"))).login("a@b.co", "pw")


def test_real_client_is_unsigned_so_no_aws_credentials_are_needed(monkeypatch):
    for k in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.delenv(k, raising=False)
    from botocore import UNSIGNED
    assert CognitoIdp("ap-south-1", "cid").client.meta.config.signature_version is UNSIGNED
