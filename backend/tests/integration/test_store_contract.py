"""Both stores must behave identically (these run against MemoryStore and DynamoDB/moto)."""
import pytest

from src.repositories.base import Put, TransactionFailed, Update
from src.utils.errors import Conflict, NotFound


def test_put_get_roundtrip_with_floats_and_nested(ctx):
    s = ctx.store
    s.create("centres", {"id": "c1", "name": "A", "lat": 12.9714, "lng": 79.1389, "n": 3, "tags": ["x", "y"], "meta": {"k": 1.5}})
    got = s.get("centres", "c1")
    assert got["lat"] == 12.9714 and got["n"] == 3 and isinstance(got["n"], int) and got["tags"] == ["x", "y"] and got["meta"] == {"k": 1.5}
    assert s.get("centres", "nope") is None


def test_create_twice_conflicts(ctx):
    ctx.store.create("centres", {"id": "c1", "name": "A"})
    with pytest.raises(Conflict):
        ctx.store.create("centres", {"id": "c1", "name": "B"})
    assert ctx.store.get("centres", "c1")["name"] == "A"


def test_update_missing_raises_not_found(ctx):
    with pytest.raises(NotFound):
        ctx.store.update("centres", "ghost", {"name": "x"})


def test_transaction_is_all_or_nothing(ctx):
    s = ctx.store
    s.create("donations", {"id": "d1", "qty_available": 5, "qty_reserved": 0})
    with pytest.raises(TransactionFailed) as e:
        s.transact([
            Update("donations", "d1", add={"qty_available": -3, "qty_reserved": 3}, at_least={"qty_available": 3}),   # ok
            Put("audit_logs", {"id": "a1", "entity_key": "x#1", "created_at": "t"}),                                    # ok
            Update("donations", "d1x", set={"a": 1}),                                                                  # missing item -> fails
        ])
    assert e.value.index == 2
    assert s.get("donations", "d1") == {"id": "d1", "qty_available": 5, "qty_reserved": 0}   # rolled back
    assert s.get("audit_logs", "a1") is None


def test_conditions_expect_and_at_least(ctx):
    s = ctx.store
    s.create("donations", {"id": "d1", "qty_available": 5, "qty_reserved": 0, "distributable": True, "condition": "good"})
    for bad in (Update("donations", "d1", set={"a": 1}, at_least={"qty_available": 6}),
                Update("donations", "d1", set={"a": 1}, expect={"condition": "new"}),
                Update("donations", "d1", set={"a": 1}, expect={"distributable": False})):
        with pytest.raises(TransactionFailed):
            s.transact([bad])
    s.transact([Update("donations", "d1", set={"a": 1}, add={"qty_available": -5}, at_least={"qty_available": 5}, expect={"distributable": True})])
    assert s.get("donations", "d1")["qty_available"] == 0


def test_query_by_index_is_ordered(ctx):
    s = ctx.store
    for i, ts in enumerate(["2026-01-03", "2026-01-01", "2026-01-02"]):
        s.create("donations", {"id": f"d{i}", "centre_id": "c1", "created_at": ts})
    s.create("donations", {"id": "other", "centre_id": "c2", "created_at": "2026-01-01"})
    assert [r["created_at"] for r in s.query("donations", "centre_id", "c1")] == ["2026-01-01", "2026-01-02", "2026-01-03"]
    assert [r["created_at"] for r in s.query("donations", "centre_id", "c1", newest_first=True)][0] == "2026-01-03"
    with pytest.raises(ValueError):
        s.query("donations", "category", "blankets")  # no such index -> must not silently scan


def test_due_reservations_only_active_and_expired(ctx):
    s = ctx.store
    for id, st, exp in [("r1", "active", "2026-01-01T00:00:00.000000Z"), ("r2", "active", "2026-03-01T00:00:00.000000Z"),
                        ("r3", "collected", "2026-01-01T00:00:00.000000Z")]:
        s.create("reservations", {"id": id, "status": st, "expires_at": exp, "volunteer_id": "v", "created_at": exp})
    assert [r["id"] for r in s.due_reservations("2026-02-01T00:00:00.000000Z")] == ["r1"]


def test_scan_returns_everything(ctx):
    for i in range(30):
        ctx.store.create("shelters", {"id": f"s{i}", "name": str(i)})
    assert len(ctx.store.scan("shelters")) == 30
