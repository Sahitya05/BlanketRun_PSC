import json
from dataclasses import dataclass
from types import SimpleNamespace

import pytest

from src.api import routes  # noqa: F401
from src.api.app import build_deps, handle_event
from src.config import Config
from src.repositories.memory import MemoryStore
from src.services import inventory, registry, shelter_requests as reqs
from src.services.context import Actor
from src.utils.clock import FixedClock
from tests.conftest import T0


@dataclass
class Resp:
    status: int
    json: dict
    headers: dict
    text: str


class Api:
    def __init__(self, deps):
        self.deps = deps

    def token(self, user_id):
        return self.deps.demo.issue(user_id)[0]

    def call(self, method, path, body=None, user=None, token=None, headers=None, query=None, raw=None, ctype="application/json"):
        h = {"Content-Type": ctype, **(headers or {})}
        if user or token:
            h["Authorization"] = f"Bearer {token or self.token(user)}"
        event = {"httpMethod": method, "path": path, "headers": h, "queryStringParameters": query,
                 "body": raw if raw is not None else (json.dumps(body) if body is not None else None), "isBase64Encoded": False}
        r = handle_event(event, self.deps)
        return Resp(r["statusCode"], json.loads(r["body"]) if r["body"] else None, r["headers"], r["body"])

    get = lambda self, path, user=None, **kw: self.call("GET", path, user=user, **kw)           # noqa: E731
    post = lambda self, path, body=None, user=None, **kw: self.call("POST", path, body if body is not None else {}, user=user, **kw)  # noqa: E731
    put = lambda self, path, body=None, user=None, **kw: self.call("PUT", path, body if body is not None else {}, user=user, **kw)    # noqa: E731


def seed_user(store, id, role, **kw):
    store.create("users", {"id": id, "name": f"{id} name", "email": f"{id}@demo.invalid", "role": role, "active": True,
                           "created_at": "2026-01-01T00:00:00.000000Z", "is_seed": True, **kw})


@pytest.fixture
def api():
    cfg = Config(demo_mode=True, cors_origins=("http://localhost:5173",), max_body_bytes=2048)
    deps = build_deps(cfg, store=MemoryStore())
    deps.ctx.clock = FixedClock(T0)
    return Api(deps)


@pytest.fixture
def w(api):
    """Two centres, two shelters, volunteers, one donation (10 blankets) and one request (8) in each side."""
    ctx, st = api.deps.ctx, api.deps.ctx.store
    admin = Actor("adm", "admin")
    c1 = registry.create_centre(ctx, admin, dict(name="Centre One", address="1 Rd", city="Vellore", lat=12.9714, lng=79.1389, contact_name="C1", contact_phone="+91 00000 11111"))
    c2 = registry.create_centre(ctx, admin, dict(name="Centre Two", address="2 Rd", city="Anantapur", lat=14.68, lng=77.6, contact_name="C2", contact_phone="+91 00000 22222"))
    s1 = registry.create_shelter(ctx, admin, dict(name="Shelter One", address="3 Rd", city="Vellore", lat=12.95, lng=79.14, contact_name="S1", contact_phone="+91 00000 33333"))
    s2 = registry.create_shelter(ctx, admin, dict(name="Shelter Two", address="4 Rd", city="Anantapur", lat=14.67, lng=77.59, contact_name="S2", contact_phone="+91 00000 44444"))
    for id, role, kw in [("adm", "admin", {}), ("adm2", "admin", {}), ("cm1", "centre_manager", {"centre_id": c1["id"]}), ("cm2", "centre_manager", {"centre_id": c2["id"]}),
                         ("sm1", "shelter_manager", {"shelter_id": s1["id"]}), ("sm2", "shelter_manager", {"shelter_id": s2["id"]})] + [(f"vol{i}", "volunteer", {}) for i in range(12)]:
        seed_user(st, id, role, **kw)
    cm1, sm1, sm2 = Actor("cm1", "centre_manager", centre_id=c1["id"]), Actor("sm1", "shelter_manager", shelter_id=s1["id"]), Actor("sm2", "shelter_manager", shelter_id=s2["id"])
    cm2 = Actor("cm2", "centre_manager", centre_id=c2["id"])
    return SimpleNamespace(
        c1=c1, c2=c2, s1=s1, s2=s2,
        d1=inventory.register_donation(ctx, cm1, dict(centre_id=c1["id"], category="blankets", quantity=10, condition="new")),
        d2=inventory.register_donation(ctx, cm2, dict(centre_id=c2["id"], category="socks", quantity=10, condition="good")),
        r1=reqs.create_request(ctx, sm1, dict(shelter_id=s1["id"], category="blankets", quantity=8, urgency="critical")),
        r2=reqs.create_request(ctx, sm2, dict(shelter_id=s2["id"], category="socks", quantity=5, urgency="high")),
    )


def claim(api, w, user="vol0", qty=8, key=None, donation=None, request=None):
    return api.post("/reservations", {"donation_id": (donation or w.d1)["id"], "request_id": (request or w.r1)["id"], "qty": qty},
                    user, headers={"Idempotency-Key": key or f"key-{user}-{qty}-0001"})
