"""Concurrency safety. 10 volunteers hit the API at the same instant (barrier-synchronised threads).
Memory store: genuinely concurrent. DynamoDB/moto: calls are serialised by SerializedClient (see conftest), which
mirrors DynamoDB's server-side serialisation of conflicting transactions; the conditions under test are ours."""
import pytest

from src.services import audit, deliveries as dlv, reservations as rsv
from src.utils.errors import Conflict, InsufficientStock, RequestNotOpen
from tests.conftest import assert_invariants, build_world, make_request, run_concurrently


def claimers(ctx, w, request, qty, n=10, key=None):
    return [lambda i=i: rsv.claim(ctx, w.vols[i], donation_id=w.donation["id"], request_id=request["id"], qty=qty,
                                  idempotency_key=key or f"concurrent-key-{i:04d}") for i in range(n)]


def stock(ctx, w):
    d = ctx.store.get("donations", w.donation["id"])
    return d["qty_available"], d["qty_reserved"]


def test_ten_volunteers_race_for_all_ten_blankets_exactly_one_wins(ctx):
    w = build_world(ctx)                       # centre holds 10 blankets
    big = make_request(ctx, w, 10)             # shelter needs 10, so only stock decides the race
    results = run_concurrently(claimers(ctx, w, big, qty=10))
    wins = [v for ok, v in results if ok]
    losses = [v for ok, v in results if not ok]
    assert len(wins) == 1, f"expected exactly one winner, got {len(wins)}"
    # Request need == stock here, so "no stock left" and "request already covered" are both true; either is a correct rejection.
    assert len(losses) == 9 and all(isinstance(e, (InsufficientStock, RequestNotOpen)) for e in losses), losses
    assert stock(ctx, w) == (0, 10)            # never negative, never oversold
    assert len(ctx.store.scan("reservations")) == 1 and len(ctx.store.scan("deliveries")) == 1
    assert [l["action"] for l in audit.list_logs(ctx, w.admin, "reservation", wins[0]["reservation"]["id"])] == ["claimed"]
    assert_invariants(ctx)


def test_partial_claims_never_exceed_stock(ctx):
    w = build_world(ctx)                       # 10 in stock
    big = make_request(ctx, w, 100)
    results = run_concurrently(claimers(ctx, w, big, qty=3))   # 10 x 3 = 30 requested
    assert sum(ok for ok, _ in results) == 3                    # only 3 x 3 = 9 fit
    assert all(isinstance(v, InsufficientStock) for ok, v in results if not ok)   # request needs 100, so only stock can reject
    assert stock(ctx, w) == (1, 9)
    assert_invariants(ctx)


def test_request_cannot_be_overfilled_when_stock_is_plentiful(ctx):
    w = build_world(ctx)
    from src.services import inventory
    inventory.adjust_stock(ctx, w.cm, w.donation["id"], 90, "bulk intake")       # 100 in stock
    req = make_request(ctx, w, 8)                                                  # shelter needs only 8
    results = run_concurrently(claimers(ctx, w, req, qty=1))
    assert sum(ok for ok, _ in results) == 8
    assert all(isinstance(v, Conflict) for ok, v in results if not ok)
    r = ctx.store.get("requests", req["id"])
    assert (r["qty_open"], r["qty_reserved"]) == (0, 8)
    assert stock(ctx, w) == (92, 8)
    assert_invariants(ctx)


def test_same_idempotency_key_sent_ten_times_at_once_reserves_once(ctx):
    w = build_world(ctx)
    big = make_request(ctx, w, 10)
    fns = [lambda: rsv.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=big["id"], qty=10, idempotency_key="double-click-key") for _ in range(10)]
    results = run_concurrently(fns)
    assert all(ok for ok, _ in results), [v for ok, v in results if not ok]         # duplicates are replays, not errors
    assert len({v["reservation"]["id"] for _, v in results}) == 1
    assert sum(1 for _, v in results if not v["replayed"]) == 1
    assert stock(ctx, w) == (0, 10) and len(ctx.store.scan("reservations")) == 1
    assert_invariants(ctx)


def test_concurrent_cancels_release_stock_only_once(ctx):
    w = build_world(ctx)
    b = rsv.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=8, idempotency_key="key-00000001")
    results = run_concurrently([lambda: rsv.cancel(ctx, w.vols[0], b["reservation"]["id"]) for _ in range(10)])
    assert all(ok and v["status"] == "cancelled" for ok, v in results)
    assert stock(ctx, w) == (10, 0)            # released once, not ten times
    assert ctx.store.get("requests", w.request["id"])["qty_open"] == 8
    assert sum(1 for l in audit.list_logs(ctx, w.admin, "reservation", b["reservation"]["id"]) if l["action"] == "cancelled") == 1
    assert_invariants(ctx)


def test_expiry_racing_pickup_has_exactly_one_winner(ctx):
    w = build_world(ctx)
    b = rsv.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=8, idempotency_key="key-00000001")
    ctx.clock.advance(minutes=61)              # reservation is now overdue
    fns = [lambda: rsv.expire_due(ctx) for _ in range(4)] + [lambda: dlv.confirm_pickup(ctx, w.vols[0], b["delivery"]["id"]) for _ in range(4)]
    run_concurrently(fns)
    res = ctx.store.get("reservations", b["reservation"]["id"])
    assert res["status"] in ("expired", "collected")
    expected = (10, 0) if res["status"] == "expired" else (2, 8)
    assert stock(ctx, w) == expected           # consistent either way: no half-applied state
    assert ctx.store.get("deliveries", b["delivery"]["id"])["status"] == ("expired" if res["status"] == "expired" else "pickup_confirmed")
    assert_invariants(ctx)


def test_concurrent_delivery_confirmations_move_stock_once(ctx):
    w = build_world(ctx)
    b = rsv.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=8, idempotency_key="key-00000001")
    d = b["delivery"]["id"]
    dlv.confirm_pickup(ctx, w.vols[0], d); dlv.start_transit(ctx, w.vols[0], d)
    results = run_concurrently([lambda: dlv.confirm_delivery(ctx, w.vols[0], d) for _ in range(10)])
    assert all(ok for ok, _ in results)
    dd = ctx.store.get("donations", w.donation["id"])
    assert (dd["qty_available"], dd["qty_reserved"], dd["qty_delivered"]) == (2, 0, 8)
    assert_invariants(ctx)


@pytest.mark.parametrize("round_", range(5))
def test_race_is_repeatable_not_a_lucky_run(ctx, round_):
    w = build_world(ctx)
    big = make_request(ctx, w, 10)
    results = run_concurrently(claimers(ctx, w, big, qty=10, n=12))
    assert sum(ok for ok, _ in results) == 1
    assert stock(ctx, w) == (0, 10)
