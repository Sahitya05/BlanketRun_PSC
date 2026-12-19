"""Access-token verification.

CognitoVerifier: RS256 only; checks signature (JWKS by `kid`), issuer, expiry (+not-before), token_use == "access",
and the app client id. Anything else (ID tokens, alg=none, HS256 'key confusion', wrong client/pool) is rejected.
DemoAuthenticator: HS256 tokens signed with a per-process random secret; only constructed in development demo mode.
The role is NEVER read from a token: callers resolve it from the Users table."""
import json
import secrets
import threading
import time
import urllib.request
from dataclasses import dataclass
from typing import Callable, Optional

import jwt
from jwt import PyJWKSet

MAX_TOKEN_CHARS = 4096
LEEWAY_SECONDS = 30
DEMO_ISSUER = "blanketrun-demo"


class AuthError(Exception):
    """`code` is client-visible (invalid_token | token_expired); `reason` is for logs only."""

    def __init__(self, code: str, reason: str):
        super().__init__(reason)
        self.code, self.reason = code, reason


@dataclass(frozen=True)
class Claims:
    sub: str
    username: str
    token_use: str
    exp: int
    email: Optional[str] = None


class JwksCache:
    """Caches the pool's public keys; refetches on an unknown `kid` at most once per `min_refresh` seconds."""

    def __init__(self, url: str, fetch: Optional[Callable[[str], dict]] = None, ttl: int = 3600, min_refresh: int = 60):
        self.url, self.ttl, self.min_refresh = url, ttl, min_refresh
        self._fetch = fetch or self._http_fetch
        self._keys: dict = {}
        self._loaded_at = 0.0
        self._lock = threading.Lock()

    @staticmethod
    def _http_fetch(url: str) -> dict:
        if not url.startswith("https://"):
            raise AuthError("invalid_token", "JWKS url must be https")
        with urllib.request.urlopen(url, timeout=3) as r:  # noqa: S310 - https enforced above
            return json.loads(r.read(200_000))

    def _refresh(self) -> None:
        jwks = self._fetch(self.url)
        self._keys = {k.key_id: k.key for k in PyJWKSet.from_dict(jwks).keys if k.key_id}
        self._loaded_at = time.time()

    def key_for(self, kid: str):
        with self._lock:
            now = time.time()
            if not self._keys or now - self._loaded_at > self.ttl:
                self._refresh()
            if kid not in self._keys and now - self._loaded_at >= self.min_refresh:
                self._refresh()  # key rotation
            if kid not in self._keys:
                raise AuthError("invalid_token", f"unknown kid {kid!r}")
            return self._keys[kid]


def _claims(payload: dict, expected_use: str = "access") -> Claims:
    if payload.get("token_use") != expected_use:
        raise AuthError("invalid_token", f"token_use is {payload.get('token_use')!r}, expected {expected_use!r}")
    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub:
        raise AuthError("invalid_token", "missing sub")
    return Claims(sub=sub, username=str(payload.get("username") or sub), token_use=expected_use, exp=int(payload["exp"]),
                  email=payload.get("email") if isinstance(payload.get("email"), str) else None)


def _decode(token: str, key, algorithms, **opts) -> dict:
    try:
        return jwt.decode(token, key, algorithms=algorithms, leeway=LEEWAY_SECONDS,
                          options={"require": ["exp", "iat", "iss", "sub"], "verify_aud": False}, **opts)
    except jwt.ExpiredSignatureError as e:
        raise AuthError("token_expired", str(e))
    except jwt.PyJWTError as e:
        raise AuthError("invalid_token", f"{type(e).__name__}: {e}")


def _check_shape(token) -> None:
    if not isinstance(token, str) or not token or len(token) > MAX_TOKEN_CHARS or token.count(".") != 2:
        raise AuthError("invalid_token", "malformed token")


class CognitoVerifier:
    def __init__(self, region: str, user_pool_id: str, client_id: str, jwks: Optional[JwksCache] = None):
        self.issuer = f"https://cognito-idp.{region}.amazonaws.com/{user_pool_id}"
        self.client_id = client_id
        self.jwks = jwks or JwksCache(f"{self.issuer}/.well-known/jwks.json")

    def verify(self, token: str) -> Claims:
        _check_shape(token)
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as e:
            raise AuthError("invalid_token", f"bad header: {e}")
        if header.get("alg") != "RS256" or not header.get("kid"):
            raise AuthError("invalid_token", f"unacceptable alg/kid: {header.get('alg')!r}")
        try:
            key = self.jwks.key_for(header["kid"])
        except AuthError:
            raise
        except Exception as e:  # network/JWKS failure: fail closed
            raise AuthError("invalid_token", f"jwks unavailable: {type(e).__name__}")
        payload = _decode(token, key, ["RS256"], issuer=self.issuer)
        if payload.get("client_id") != self.client_id:
            raise AuthError("invalid_token", "client_id mismatch")
        return _claims(payload)


class DemoAuthenticator:
    """Development-only. Never constructed in production (see api.app.build_authenticator and Config)."""

    def __init__(self, secret: Optional[str] = None, ttl_seconds: int = 8 * 3600, now: Callable[[], float] = time.time):
        self._secret, self.ttl, self._now = secret or secrets.token_urlsafe(48), ttl_seconds, now

    def issue(self, user_id: str) -> tuple[str, int]:
        iat = int(self._now())
        token = jwt.encode({"iss": DEMO_ISSUER, "sub": user_id, "username": user_id, "token_use": "access", "iat": iat, "exp": iat + self.ttl},
                           self._secret, algorithm="HS256")
        return token, self.ttl

    def verify(self, token: str) -> Claims:
        _check_shape(token)
        return _claims(_decode(token, self._secret, ["HS256"], issuer=DEMO_ISSUER))
