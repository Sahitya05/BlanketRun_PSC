import base64
import json
import time

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

from src.auth.tokens import AuthError, CognitoVerifier, DemoAuthenticator, JwksCache

REGION, POOL, CLIENT = "ap-south-1", "ap-south-1_TESTPOOL", "client-abc"
ISS = f"https://cognito-idp.{REGION}.amazonaws.com/{POOL}"


def make_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def jwks_for(*pairs):
    return {"keys": [{**RSAAlgorithm.to_jwk(k.public_key(), as_dict=True), "kid": kid, "alg": "RS256", "use": "sig"} for kid, k in pairs]}


KEY, OTHER = make_key(), make_key()


@pytest.fixture
def verifier():
    return CognitoVerifier(REGION, POOL, CLIENT, JwksCache("https://x/jwks", fetch=lambda url: jwks_for(("kid1", KEY))))


def mint(key=KEY, kid="kid1", alg="RS256", **over):
    now = int(time.time())
    claims = {"sub": "user-123", "iss": ISS, "client_id": CLIENT, "token_use": "access", "username": "user-123", "iat": now, "exp": now + 3600, **over}
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, key, algorithm=alg, headers={"kid": kid})


def reject(verifier, token, code="invalid_token"):
    with pytest.raises(AuthError) as e:
        verifier.verify(token)
    assert e.value.code == code
    return e.value


def test_valid_token(verifier):
    c = verifier.verify(mint())
    assert (c.sub, c.token_use) == ("user-123", "access")


def test_expired_token_has_distinct_code(verifier):
    reject(verifier, mint(exp=int(time.time()) - 600), "token_expired")


def test_small_clock_skew_is_tolerated(verifier):
    assert verifier.verify(mint(exp=int(time.time()) - 5)).sub == "user-123"


@pytest.mark.parametrize("over", [
    dict(iss="https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_OTHERPOOL"),
    dict(iss="https://evil.example.com/pool"),
    dict(client_id="someone-elses-client"),
    dict(client_id=None),
    dict(token_use="id"),                       # ID tokens must not be accepted as access tokens
    dict(token_use=None),
    dict(exp=None), dict(iat=None), dict(sub=None), dict(sub=""),
    dict(nbf=int(time.time()) + 3600),
])
def test_claim_violations_rejected(verifier, over):
    reject(verifier, mint(**over))


def test_signature_checks(verifier):
    reject(verifier, mint(key=OTHER))                               # signed by a different key, same kid
    reject(verifier, mint(kid="unknown-kid"))
    t = mint().split(".")
    forged = {"sub": "admin-user", "iss": ISS, "client_id": CLIENT, "token_use": "access", "iat": 1, "exp": int(time.time()) + 999}
    t[1] = base64.urlsafe_b64encode(json.dumps(forged).encode()).rstrip(b"=").decode()
    reject(verifier, ".".join(t))                                   # tampered payload, original signature


def test_algorithm_confusion_attacks_rejected(verifier):
    none_token = jwt.encode({"sub": "u", "iss": ISS, "client_id": CLIENT, "token_use": "access", "iat": 1, "exp": int(time.time()) + 999}, None, algorithm="none", headers={"kid": "kid1"})
    reject(verifier, none_token)
    import hashlib, hmac
    pem = KEY.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()  # noqa: E731
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT", "kid": "kid1"}).encode())
    body = b64(json.dumps({"sub": "u", "iss": ISS, "client_id": CLIENT, "token_use": "access", "iat": int(time.time()), "exp": int(time.time()) + 999}).encode())
    sig = b64(hmac.new(pem, f"{head}.{body}".encode(), hashlib.sha256).digest())   # forged by hand, as an attacker would
    hs = f"{head}.{body}.{sig}"
    reject(verifier, hs)                                            # HS256 signed with the public key as HMAC secret


@pytest.mark.parametrize("bad", ["", "abc", "a.b", "a.b.c", "....", None, 123, "x" * 5000, "Bearer abc.def.ghi"])
def test_malformed_tokens_rejected(verifier, bad):
    reject(verifier, bad)


def test_jwks_outage_fails_closed():
    def boom(url): raise OSError("network down")
    v = CognitoVerifier(REGION, POOL, CLIENT, JwksCache("https://x/jwks", fetch=boom))
    reject(v, mint())


def test_key_rotation_refetches_but_is_rate_limited():
    state = {"calls": 0, "keys": [("kid1", KEY)]}

    def fetch(url):
        state["calls"] += 1
        return jwks_for(*state["keys"])
    v = CognitoVerifier(REGION, POOL, CLIENT, JwksCache("https://x/jwks", fetch=fetch, min_refresh=0))
    v.verify(mint())
    state["keys"].append(("kid2", OTHER))
    assert v.verify(mint(key=OTHER, kid="kid2")).sub == "user-123"          # rotation picked up
    limited = CognitoVerifier(REGION, POOL, CLIENT, JwksCache("https://x/jwks", fetch=fetch, min_refresh=3600))
    limited.verify(mint())
    before = state["calls"]
    for _ in range(5):
        reject(limited, mint(kid="nope"))
    assert state["calls"] == before                                          # unknown kids cannot hammer the JWKS endpoint


def test_jwks_url_must_be_https():
    with pytest.raises(AuthError):
        JwksCache("http://insecure/jwks").key_for("kid1")


# ---- demo authenticator ---------------------------------------------------------------------------------
def test_demo_tokens_roundtrip_expire_and_stay_separate(verifier):
    clock = {"t": time.time()}
    d = DemoAuthenticator(secret="s" * 40, ttl_seconds=60, now=lambda: clock["t"])
    tok, ttl = d.issue("u_admin")
    assert ttl == 60 and d.verify(tok).sub == "u_admin"
    reject(d, jwt.encode({"sub": "u_admin", "iss": "blanketrun-demo", "token_use": "access", "iat": 1, "exp": int(time.time()) + 999}, "wrong-secret-wrong-secret-wrong-secret", algorithm="HS256"))
    clock["t"] += 3600
    reject(DemoAuthenticator(secret="s" * 40), jwt.encode({"sub": "u", "iss": "blanketrun-demo", "token_use": "access", "iat": 1, "exp": int(time.time()) - 600}, "s" * 40, algorithm="HS256"), "token_expired")
    reject(verifier, tok)                                                    # a demo token is worthless against the Cognito verifier
    reject(DemoAuthenticator(), mint())                                      # and a Cognito token against demo auth
    assert DemoAuthenticator()._secret != DemoAuthenticator()._secret        # random per process
