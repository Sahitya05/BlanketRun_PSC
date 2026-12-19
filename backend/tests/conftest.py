from __future__ import annotations

import os
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from src.config import Config
from src.repositories.memory import MemoryStore
from src.services import inventory, registry, shelter_requests
from src.services.context import Actor, Context
from src.utils.clock import FixedClock

T0 = datetime(2026, 12, 17, 10, 0, 0, tzinfo=timezone.utc)

os.environ.setdefault("SECRET_KEY", "pytest-secret-key-not-for-production")
os.environ.setdefault("REQUIRE_EMAIL_VERIFICATION", "false")
os.environ.setdefault("SMTP_HOST", "")
os.environ.setdefault("BOOTSTRAP_ADMIN_TOKEN", "test-bootstrap-token")


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[TestClient, None, None]:
    db_file = tmp_path / "test.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("SECRET_KEY", "pytest-secret-key-not-for-production")
    monkeypatch.setenv("REQUIRE_EMAIL_VERIFICATION", "false")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_TOKEN", "test-bootstrap-token")

    from app.config import get_settings
    from app.db.session import init_db, reset_engine

    get_settings.cache_clear()
    reset_engine()
    init_db()

    from app.main import create_app

    with TestClient(create_app()) as test_client:
        yield test_client

    reset_engine()
    get_settings.cache_clear()


@pytest.fixture()
def ctx() -> Context:
    """Isolated service context backed by the thread-safe in-memory store."""
    return Context(store=MemoryStore(), clock=FixedClock(T0), config=Config())


@pytest.fixture()
def mctx() -> Context:
    """Matching-service tests use the same isolated in-memory context."""
    return Context(store=MemoryStore(), clock=FixedClock(T0), config=Config())


def build_world(ctx: Context):
    admin = Actor("admin", "admin")
    centre = registry.create_centre(ctx, admin, dict(
        name="Vellore Centre", address="1 Centre Road", city="Vellore",
        lat=12.9714, lng=79.1389, contact_name="Centre Contact", contact_phone="9000000001",
    ))
    shelter = registry.create_shelter(ctx, admin, dict(
        name="Vellore Shelter", address="2 Shelter Road", city="Vellore",
        lat=12.9500, lng=79.1400, contact_name="Shelter Contact", contact_phone="9000000002",
    ))
    cm = Actor("cm1", "centre_manager", centre_id=centre["id"])
    sm = Actor("sm1", "shelter_manager", shelter_id=shelter["id"])
    vols = [Actor(f"vol{i}", "volunteer") for i in range(12)]
    donation = inventory.register_donation(ctx, cm, dict(
        centre_id=centre["id"], category="blankets", quantity=10, condition="new",
    ))
    request = shelter_requests.create_request(ctx, sm, dict(
        shelter_id=shelter["id"], category="blankets", quantity=8, urgency="critical",
    ))
    return SimpleNamespace(
        admin=admin, cm=cm, sm=sm, vols=vols, centre=centre, shelter=shelter,
        donation=donation, request=request,
    )


def make_request(ctx: Context, world, quantity: int, category: str = "blankets") -> dict:
    return shelter_requests.create_request(ctx, world.sm, dict(
        shelter_id=world.shelter["id"], category=category, quantity=quantity, urgency="critical",
    ))


def run_concurrently(functions):
    """Run callables concurrently; return (success, value_or_exception) pairs."""
    with ThreadPoolExecutor(max_workers=max(1, len(functions))) as pool:
        futures = [pool.submit(fn) for fn in functions]
        results = []
        for future in futures:
            try:
                results.append((True, future.result()))
            except Exception as exc:  # tests inspect expected race outcomes
                results.append((False, exc))
        return results


def assert_invariants(ctx: Context) -> None:
    for donation in ctx.store.scan("donations"):
        assert donation["qty_total"] == sum(
            donation[k] for k in ("qty_available", "qty_reserved", "qty_delivered", "qty_discarded")
        ), f"Donation stock invariant failed for {donation['id']}"
        assert all(donation[k] >= 0 for k in ("qty_available", "qty_reserved", "qty_delivered", "qty_discarded"))
    for request in ctx.store.scan("requests"):
        assert request["qty_needed"] == sum(
            request[k] for k in ("qty_open", "qty_reserved", "qty_delivered")
        ), f"Request quantity invariant failed for {request['id']}"
        assert all(request[k] >= 0 for k in ("qty_open", "qty_reserved", "qty_delivered"))
