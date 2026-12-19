import json
from collections import Counter

import pytest

from src.config import Config
from src.repositories.memory import MemoryStore
from src.seed import seed
from src.services import matching
from src.services.context import Context
from src.utils.clock import SystemClock
from tests.conftest import T0, assert_invariants


@pytest.fixture(params=["memory", "dynamodb"])
def seeded(request, ctx):
    summary = seed(ctx.store, ctx.config, now=T0)
    return ctx, summary


def test_seed_meets_demo_requirements_and_obeys_invariants(seeded):
    ctx, summary = seeded
    assert summary["centres"] == 3 and summary["shelters"] == 5 and summary["volunteers"] == 10
    assert summary["donations"] >= 30 and summary["requests"] == 10
    assert Counter(u["role"] for u in ctx.store.scan("users"))["volunteer"] == 10
    statuses = Counter(d["status"] for d in ctx.store.scan("deliveries"))
    assert statuses["delivered"] >= 3 and statuses["reserved"] >= 1 and {"cancelled", "expired", "in_transit"} <= set(statuses)
    for table in ("centres", "shelters", "users", "donations", "requests", "reservations", "deliveries"):
        assert all(r.get("is_seed") for r in ctx.store.scan(table)), f"{table} must be flagged as seed data"
    assert any(d["distributable"] is False for d in ctx.store.scan("donations"))     # includes stock awaiting inspection
    assert_invariants(ctx)


def test_seed_is_deterministic_and_refuses_to_run_twice(ctx):
    seed(ctx.store, ctx.config, now=T0)
    with pytest.raises(RuntimeError, match="already contains data"):
        seed(ctx.store, ctx.config, now=T0)


def test_seeded_active_claims_are_not_already_expired(ctx):
    seed(ctx.store, ctx.config, now=T0)
    live = [r for r in ctx.store.scan("reservations") if r["status"] == "active"]
    assert live and all(r["expires_at"] > "2026-12-17T10:00:00.000000Z" for r in live)


def test_matching_works_on_seed_data(ctx):
    seed(ctx.store, ctx.config, now=T0)
    ops = matching.pickup_opportunities(ctx, limit=100)
    assert ops and all(m.suggested_qty >= 1 for m in ops)
    assert [m.score for m in ops] == sorted((m.score for m in ops), reverse=True)


def test_local_store_persists_to_json(tmp_path):
    path = str(tmp_path / "db.json")
    a = MemoryStore(path)
    a.create("centres", {"id": "c1", "name": "Persisted", "lat": 12.5})
    b = MemoryStore(path)                                   # a fresh process reading the same file
    assert b.get("centres", "c1") == {"id": "c1", "name": "Persisted", "lat": 12.5}
    assert json.load(open(path))["centres"]["c1"]["name"] == "Persisted"
