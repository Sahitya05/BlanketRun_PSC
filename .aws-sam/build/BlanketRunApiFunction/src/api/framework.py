"""Minimal HTTP framework shared by Lambda and the local server: routing, strict input validation, pagination."""
import base64
import re
from dataclasses import dataclass, field
from typing import Callable, Optional

from ..services.context import Actor
from ..utils.errors import BadRequest, ValidationError

PAGE_MAX = 100
_PARAM = re.compile(r"\{(\w+)\}")


@dataclass
class Request:
    method: str
    path: str
    params: dict
    query: dict
    body: dict
    headers: dict           # lower-cased names
    request_id: str
    deps: object
    actor: Optional[Actor] = None
    token: Optional[str] = None

    @property
    def ctx(self):
        return self.deps.ctx

    def q(self, name: str, allowed: Optional[set] = None, default=None):
        v = self.query.get(name, default)
        if v is None:
            return None
        if not isinstance(v, str) or len(v) > 200 or (allowed is not None and v not in allowed):
            raise ValidationError(f"Invalid value for query parameter '{name}'", field=name)
        return v

    def page(self, rows: list) -> dict:
        try:
            limit = int(self.query.get("limit", 25))
            offset = int(base64.urlsafe_b64decode(self.query["cursor"].encode()).decode()) if self.query.get("cursor") else 0
        except (ValueError, TypeError, UnicodeError):
            raise ValidationError("Invalid pagination parameters", field="cursor")
        if not 1 <= limit <= PAGE_MAX or offset < 0:
            raise ValidationError(f"limit must be between 1 and {PAGE_MAX}", field="limit")
        nxt = base64.urlsafe_b64encode(str(offset + limit).encode()).decode() if offset + limit < len(rows) else None
        return {"items": rows[offset:offset + limit], "limit": limit, "next_cursor": nxt}


@dataclass
class Route:
    method: str
    template: str
    regex: re.Pattern
    handler: Callable
    roles: Optional[frozenset]          # internal role values; None => any authenticated user
    public: bool
    fields: frozenset                   # allowed body keys (strict allow-list => no mass assignment)
    demo_only: bool


@dataclass
class Router:
    routes: list = field(default_factory=list)

    def add(self, method: str, template: str, *, roles=None, public=False, fields=(), demo_only=False):
        regex = re.compile("^" + _PARAM.sub(r"(?P<\1>[A-Za-z0-9_\-]{1,100})", template) + "$")

        def deco(fn):
            self.routes.append(Route(method, template, regex, fn, frozenset(roles) if roles else None, public, frozenset(fields), demo_only))
            return fn
        return deco

    def match(self, method: str, path: str):
        """Returns (route|None, params, allowed_methods_for_path)."""
        allowed = set()
        for r in self.routes:
            m = r.regex.match(path)
            if m:
                allowed.add(r.method)
                if r.method == method:
                    return r, m.groupdict(), allowed
        return None, {}, allowed


def check_fields(body: dict, allowed: frozenset) -> None:
    unknown = sorted(set(body) - allowed)
    if unknown:
        raise ValidationError("Unknown field(s) in request body", unknown_fields=unknown[:10])


def parse_body(raw, is_b64: bool, content_type: str, max_bytes: int) -> dict:
    from ..utils.errors import PayloadTooLarge, UnsupportedMediaType
    import json
    if raw in (None, ""):
        return {}
    try:
        data = base64.b64decode(raw, validate=True) if is_b64 else raw.encode("utf-8") if isinstance(raw, str) else bytes(raw)
    except Exception:
        raise BadRequest("Malformed request body")
    if len(data) > max_bytes:
        raise PayloadTooLarge(f"Request body must be at most {max_bytes} bytes")
    if content_type and not content_type.lower().startswith("application/json"):
        raise UnsupportedMediaType("Content-Type must be application/json")
    try:
        body = json.loads(data)
    except (ValueError, RecursionError):
        raise BadRequest("Request body is not valid JSON")
    if not isinstance(body, dict):
        raise ValidationError("Request body must be a JSON object")
    return body
