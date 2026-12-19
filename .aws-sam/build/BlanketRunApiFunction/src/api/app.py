"""Dispatcher: API Gateway proxy event in, proxy response out. Never raises; never leaks internals."""
import json
import logging
import time
import uuid
from dataclasses import dataclass
from typing import Optional

from ..auth.roles import to_api
from ..auth.tokens import AuthError, CognitoVerifier, DemoAuthenticator
from ..config import Config
from ..models.enums import Role
from ..repositories.factory import create_store
from ..services import notifications, registry, uploads
from ..services.context import Actor, Context
from ..utils.clock import SystemClock
from ..utils.errors import AppError, BadRequest, Forbidden, MethodNotAllowed, NotFound, Unauthenticated
from .framework import Request, Router, check_fields, parse_body

log = logging.getLogger("blanketrun.api")
router = Router()


class ConfigError(RuntimeError):
    pass


@dataclass
class Deps:
    ctx: Context
    verifier: object                 # CognitoVerifier or DemoAuthenticator
    demo: Optional[DemoAuthenticator]
    idp: object = None               # CognitoIdp (None in pure-demo mode)

    @property
    def cfg(self) -> Config:
        return self.ctx.config


def build_deps(cfg: Config, store=None, verifier=None, idp=None) -> Deps:
    """Wires auth. Demo auth can only exist when APP_ENV != production (Config also enforces this)."""
    if cfg.app_env == "production" and cfg.demo_mode:
        raise ConfigError("Demo mode is forbidden in production")
    try:
        storage = uploads.build_storage(cfg)
    except ValueError as exc:
        raise ConfigError(str(exc)) from exc
    ctx = Context(store or create_store(cfg), SystemClock(), cfg, notifier=notifications.build_notifier(cfg), storage=storage)
    demo = DemoAuthenticator() if cfg.demo_mode else None
    if verifier is None:
        if demo:
            verifier = demo
        elif cfg.cognito_user_pool_id and cfg.cognito_client_id:
            verifier = CognitoVerifier(cfg.aws_region, cfg.cognito_user_pool_id, cfg.cognito_client_id)
        else:
            raise ConfigError("Set COGNITO_USER_POOL_ID and COGNITO_APP_CLIENT_ID (or DEMO_MODE=true for local development)")
    if idp is None and cfg.cognito_client_id and not cfg.demo_mode:
        from ..auth.cognito_idp import CognitoIdp
        idp = CognitoIdp(cfg.aws_region, cfg.cognito_client_id)
    return Deps(ctx, verifier, demo, idp)


def authenticate(deps: Deps, headers: dict) -> tuple[Actor, str]:
    scheme, _, token = headers.get("authorization", "").partition(" ")
    token = token.strip()
    if scheme.lower() != "bearer" or not token:
        raise Unauthenticated("Authentication required")
    try:
        claims = deps.verifier.verify(token)
    except AuthError as e:
        log.info("token rejected: %s", e.reason)  # reason is logged, never returned
        raise Unauthenticated("Your session has expired" if e.code == "token_expired" else "Invalid authentication token", code=e.code)
    store = deps.ctx.store
    user = store.get("users", claims.sub)
    if not user:
        if deps.cfg.demo_mode or not deps.cfg.self_registration:
            raise Forbidden("No profile exists for this account; ask an administrator")
        user = registry.provision_volunteer(deps.ctx, claims.sub, claims.email or "", claims.username if claims.username != claims.sub else "")
    if not user.get("active", True):
        raise Forbidden("This account has been disabled")
    if user["role"] not in {r.value for r in Role}:
        raise Forbidden("This account has no valid role")
    if (user["role"] == Role.CENTRE_MANAGER.value and not user.get("centre_id")) or (user["role"] == Role.SHELTER_MANAGER.value and not user.get("shelter_id")):
        raise Forbidden("This account is not linked to a centre or shelter; ask an administrator")
    # Role, centre and shelter scope come from OUR database, never from the token or any request header/body.
    return Actor(user["id"], user["role"], user.get("centre_id"), user.get("shelter_id")), token


def _headers(origin: Optional[str], cfg: Config, request_id: str, extra: Optional[dict] = None) -> dict:
    h = {"Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
         "Strict-Transport-Security": "max-age=63072000; includeSubDomains", "X-Request-Id": request_id, "Vary": "Origin"}
    if origin and origin in cfg.cors_origins:
        h.update({"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key",
                  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS", "Access-Control-Max-Age": "600"})
    return {**h, **(extra or {})}


def _respond(status: int, payload, origin, cfg, rid, extra=None) -> dict:
    return {"statusCode": status, "headers": _headers(origin, cfg, rid, extra), "body": "" if status == 204 else json.dumps(payload, separators=(",", ":"))}


def _respond_binary(status: int, data: bytes, content_type: str, origin, cfg, rid) -> dict:
    import base64
    headers = _headers(
        origin,
        cfg,
        rid,
        {"Content-Type": content_type, "Content-Disposition": "inline", "Cache-Control": "private, max-age=300"},
    )
    return {
        "statusCode": status,
        "headers": headers,
        "body": base64.b64encode(data).decode("ascii"),
        "isBase64Encoded": True,
    }


def handle_event(event: dict, deps: Deps) -> dict:
    cfg, rid, started = deps.cfg, uuid.uuid4().hex, time.monotonic()
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items() if isinstance(v, str)}
    origin, method = headers.get("origin"), str(event.get("httpMethod") or "").upper()
    path = str(event.get("path") or "/")
    path = path.rstrip("/") or "/"
    extra, route, actor, status, allowed = None, None, None, 500, set()
    try:
        route, params, allowed = router.match(method, path)
        if method == "OPTIONS":
            status = 204 if allowed else 404
            return _respond(status, None, origin, cfg, rid)
        if not route:
            if allowed:
                raise MethodNotAllowed("Method not allowed")
            raise NotFound("Resource not found")
        if route.demo_only and not cfg.demo_mode:
            raise NotFound("Resource not found")
        if path.startswith("/uploads/local/") and (cfg.app_env == "production" or cfg.storage_backend != "local"):
            raise NotFound("Resource not found")
        is_local_upload = path.startswith("/uploads/local/") and method == "PUT"
        if is_local_upload:
            body = {"_raw": event.get("body"), "_b64": bool(event.get("isBase64Encoded")), "_ctype": headers.get("content-type", "")}
        else:
            body = parse_body(event.get("body"), bool(event.get("isBase64Encoded")), headers.get("content-type", ""), cfg.max_body_bytes) \
                if method in ("POST", "PUT", "PATCH") else {}
            check_fields(body, route.fields)
        token = None
        if not route.public:
            actor, token = authenticate(deps, headers)
            if route.roles and actor.role not in route.roles:
                raise Forbidden("You do not have permission to perform this action")
        qs = {k: v for k, v in (event.get("queryStringParameters") or {}).items() if isinstance(v, str)}
        req = Request(method, path, params, qs, body, headers, rid, deps, actor, token)
        result = route.handler(req)
        if isinstance(result, tuple) and len(result) == 2 and isinstance(result[0], bytes):
            status = 200
            return _respond_binary(200, result[0], result[1], origin, cfg, rid)
        code, payload = result if isinstance(result, tuple) else (200, result)
        status = code
        return _respond(code, payload, origin, cfg, rid)
    except AppError as e:
        status = e.status
        if e.status == 401:
            extra = {"WWW-Authenticate": 'Bearer error="invalid_token"'}
        if e.status == 405:
            extra = {"Allow": ", ".join(sorted(allowed))}
        return _respond(e.status, {**e.to_dict(), "request_id": rid}, origin, cfg, rid, extra)
    except Exception:  # noqa: BLE001 - last line of defence: log fully, answer generically
        log.exception("unhandled error request_id=%s %s %s", rid, method, route.template if route else path)
        status = 500
        return _respond(500, {"error": {"code": "internal_error", "message": "Something went wrong. Please try again."}, "request_id": rid}, origin, cfg, rid)
    finally:
        log.info("request_id=%s %s %s -> %s user=%s %dms", rid, method, route.template if route else "-", status,
                 actor.user_id if actor else "-", (time.monotonic() - started) * 1000)
