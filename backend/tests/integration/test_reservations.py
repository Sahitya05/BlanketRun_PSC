from datetime import timedelta

import pytest

from src.services import audit, deliveries as dlv, inventory, matching, reservations as rsv
from src.services.context import Actor
from src.utils.errors import (Conflict, Forbidden, IdempotencyConflict, InsufficientStock, InvalidTransition,
                              NotFound, RequestNotOpen, ValidationError)
from tests.conftest import assert_invariants, build_world, make_request


def claim(ctx, w, vol=0, qty=8, key=None, donation=None, request=None):
    return rsv.claim(ctx, w.vols[vol], donation_id=(donation or w.donation)["id"], request_id=(request or w.request)["id"],
                     qty=qty, idempotency_key=key or f"key-{vol:08d}-{qty}")


def stock(ctx, w):
    d = ctx.store.get("donations", w.donation["id"])
    return d["qty_available"], d["qty_reserved"], d["qty_delivered"]


def test_claim_reserves_atomically(ctx):
    w = build_world(ctx)
    b = claim(ctx, w)
    assert b["replayed"] is False
    assert (b["reservation"]["status"], b["delivery"]["status"], b["delivery"]["qty"]) == ("active", "reserved", 8)
    assert stock(ctx, w) == (2, 8, 0)
    r = ctx.store.get("requests", w.request["id"])
    assert (r["qty_open"], r["qty_reserved"]) == (0, 8)
    assert b["delivery"]["distance_km"] > 0
    assert [l["action"] for l in audit.list_logs(ctx, w.admin, "reservation", b["reservation"]["id"])] == ["claimed"]
    assert_invariants(ctx)


def test_claim_more_than_available_fails_without_side_effects(ctx):
    w = build_world(ctx)
    big = make_request(ctx, w, 50)
    with pytest.raises(InsufficientStock) as e:
        claim(ctx, w, qty=11, request=big)
    assert e.value.details["available"] == 10
    assert stock(ctx, w) == (10, 0, 0) and ctx.store.scan("reservations") == []
    assert_invariants(ctx)


def test_claim_more_than_request_needs_fails(ctx):
    w = build_world(ctx)  # request needs 8, stock 10
    with pytest.raises(Conflict) as e:
        claim(ctx, w, qty=9)
    assert e.value.details["still_needed"] == 8
    assert stock(ctx, w) == (10, 0, 0)


def test_two_volunteers_cannot_overfill_one_request(ctx):
    w = build_world(ctx)
    claim(ctx, w, vol=0, qty=5)
    with pytest.raises(Conflict):
        claim(ctx, w, vol=1, qty=5)
    claim(ctx, w, vol=1, qty=3)
    with pytest.raises(Conflict, match="cannot be claimed"):
        claim(ctx, w, vol=2, qty=1)  # request fully covered
    assert_invariants(ctx)


@pytest.mark.parametrize("qty", [0, -1, 2.5, "3", None, True])
def test_claim_rejects_invalid_quantities(ctx, qty):
    w = build_world(ctx)
    with pytest.raises(ValidationError):
        rsv.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=qty, idempotency_key="key-00000001")


def test_claim_rejects_bad_keys_unknown_ids_and_wrong_roles(ctx):
    w = build_world(ctx)
    with pytest.raises(ValidationError):
        claim(ctx, w, key="short")
    with pytest.raises(NotFound):
        claim(ctx, w, donation={"id": "nope"})
    for actor in (w.sm, w.cm, w.admin):
        with pytest.raises(Forbidden):
            rsv.claim(ctx, actor, donation_id=w.donation["id"], request_id=w.request["id"], qty=1, idempotency_key="key-00000001")


def test_category_mismatch_and_non_distributable_cannot_be_claimed(ctx):
    w = build_world(ctx)
    socks_req = make_request(ctx, w, 5, category="socks")
    with pytest.raises(Conflict, match="category"):
        claim(ctx, w, request=socks_req)
    held = inventory.register_donation(ctx, w.cm, dict(centre_id=w.centre["id"], category="socks", quantity=9, condition="needs_inspection"))
    with pytest.raises(Conflict, match="condition"):
        claim(ctx, w, qty=5, donation=held, request=socks_req)
    # Defence in depth: even if the pre-check is bypassed (stale read), the transaction's own condition blocks it.
    from src.repositories.base import TransactionFailed, Update
    with pytest.raises(TransactionFailed):
        ctx.store.transact([Update("donations", held["id"], add={"qty_available": -5, "qty_reserved": 5}, at_least={"qty_available": 5}, expect={"distributable": True})])
    assert ctx.store.get("donations", held["id"])["qty_available"] == 9


def test_idempotent_retry_returns_same_reservation(ctx):
    w = build_world(ctx)
    first = claim(ctx, w, key="retry-key-0001")
    again = claim(ctx, w, key="retry-key-0001")
    assert again["replayed"] is True and again["reservation"]["id"] == first["reservation"]["id"]
    assert stock(ctx, w) == (2, 8, 0) and len(ctx.store.scan("reservations")) == 1
    with pytest.raises(IdempotencyConflict):
        claim(ctx, w, qty=3, key="retry-key-0001")  # same key, different payload
    assert_invariants(ctx)


def test_same_key_from_different_volunteers_is_independent(ctx):
    w = build_world(ctx)
    claim(ctx, w, vol=0, qty=4, key="shared-key-001")
    claim(ctx, w, vol=1, qty=4, key="shared-key-001")
    assert stock(ctx, w) == (2, 8, 0)


# -- cancellation & expiry -----------------------------------------------------------------------
def test_cancel_releases_stock_and_is_idempotent(ctx):
    w = build_world(ctx)
    b = claim(ctx, w)
    with pytest.raises(Forbidden):
        rsv.cancel(ctx, w.vols[1], b["reservation"]["id"])
    out = rsv.cancel(ctx, w.vols[0], b["reservation"]["id"], "changed plans")
    assert out["status"] == "cancelled" and out["cancel_reason"] == "changed plans"
    assert stock(ctx, w) == (10, 0, 0)
    assert ctx.store.get("deliveries", b["delivery"]["id"])["status"] == "cancelled"
    assert rsv.cancel(ctx, w.vols[0], b["reservation"]["id"])["status"] == "cancelled"
    assert stock(ctx, w) == (10, 0, 0)  # second cancel must not double-release
    assert ctx.store.get("requests", w.request["id"])["qty_open"] == 8
    claim(ctx, w, vol=1)  # stock is claimable again
    assert_invariants(ctx)


def test_cannot_cancel_after_pickup(ctx):
    w = build_world(ctx)
    b = claim(ctx, w)
    dlv.confirm_pickup(ctx, w.vols[0], b["delivery"]["id"])
    with pytest.raises(InvalidTransition):
        rsv.cancel(ctx, w.vols[0], b["reservation"]["id"])
    assert stock(ctx, w) == (2, 8, 0)


def test_expiry_releases_only_overdue_active_reservations(ctx):
    w = build_world(ctx)
    r2, r3 = make_request(ctx, w, 1), make_request(ctx, w, 1)
    b1, b2 = claim(ctx, w, vol=0, qty=8), claim(ctx, w, vol=1, qty=1, request=r2)
    assert rsv.expire_due(ctx) == []                                    # nothing due yet
    ctx.clock.advance(minutes=30)
    b3 = claim(ctx, w, vol=2, qty=1, request=r3)                         # fresh claim, expires later
    dlv.confirm_pickup(ctx, w.vols[1], b2["delivery"]["id"])             # collected => exempt from expiry
    ctx.clock.advance(minutes=31)                                        # b1 overdue (61m), b3 not (31m)
    assert rsv.expire_due(ctx) == [b1["reservation"]["id"]]
    assert ctx.store.get("deliveries", b1["delivery"]["id"])["status"] == "expired"
    assert ctx.store.get("reservations", b2["reservation"]["id"])["status"] == "collected"
    assert ctx.store.get("reservations", b3["reservation"]["id"])["status"] == "active"
    assert stock(ctx, w) == (8, 2, 0)                                    # 8 released; b2+b3 still held
    assert rsv.expire_due(ctx) == []                                     # idempotent
    assert ctx.store.get("requests", w.request["id"])["qty_open"] == 8
    assert [l["actor_id"] for l in audit.list_logs(ctx, w.admin, "reservation", b1["reservation"]["id"])][0] == "system"
    assert_invariants(ctx)


def test_expired_reservation_cannot_be_collected_and_stock_is_reclaimable(ctx):
    w = build_world(ctx)
    b = claim(ctx, w)
    ctx.clock.advance(minutes=61)
    rsv.expire_due(ctx)
    with pytest.raises(InvalidTransition):
        dlv.confirm_pickup(ctx, w.vols[0], b["delivery"]["id"])
    claim(ctx, w, vol=1)  # another volunteer can now take the stock
    assert stock(ctx, w) == (2, 8, 0)
    assert_invariants(ctx)


def test_reservation_ttl_is_configurable(ctx):
    import dataclasses
    ctx.config = dataclasses.replace(ctx.config, reservation_ttl_minutes=5)
    w = build_world(ctx)
    b = claim(ctx, w)
    ctx.clock.advance(minutes=6)
    assert rsv.expire_due(ctx) == [b["reservation"]["id"]]


# -- delivery workflow ------------------------------------------------------------------------------
def test_full_hackathon_workflow_end_to_end(ctx):
    """Admin creates centre+shelter; centre registers 10 blankets; shelter requests 8; matching recommends the centre;
    volunteer claims, collects, delivers; shelter confirms; admin sees the delivered quantity."""
    w = build_world(ctx)
    top = matching.matches_for_request(ctx, w.request["id"])[0]
    assert (top.centre_id, top.donation_id, top.suggested_qty) == (w.centre["id"], w.donation["id"], 8)
    b = rsv.claim(ctx, w.vols[0], donation_id=top.donation_id, request_id=top.request_id, qty=top.suggested_qty, idempotency_key="demo-claim-0001")
    d = b["delivery"]["id"]
    assert stock(ctx, w) == (2, 8, 0)
    assert dlv.confirm_pickup(ctx, w.vols[0], d)["status"] == "pickup_confirmed"
    assert dlv.start_transit(ctx, w.vols[0], d)["status"] == "in_transit"
    done = dlv.confirm_delivery(ctx, w.vols[0], d)
    assert done["status"] == "delivered" and done["delivered_at"]
    assert stock(ctx, w) == (2, 0, 8)
    req = ctx.store.get("requests", w.request["id"])
    assert (req["status"], req["qty_delivered"]) == ("fulfilled", 8)
    rec = dlv.confirm_receipt(ctx, w.sm, d, 8)
    assert (rec["receipt_status"], rec["received_qty"]) == ("confirmed", 8)
    assert sum(x["qty"] for x in dlv.list_deliveries(ctx, w.admin, "delivered")) == 8
    actions = [l["action"] for l in reversed(audit.list_logs(ctx, w.admin, "delivery", d))]
    assert actions == ["pickup_confirmed", "in_transit", "delivered", "receipt_confirmed"]
    assert matching.pickup_opportunities(ctx) == []
    assert_invariants(ctx)


def test_status_transitions_enforced_and_idempotent(ctx):
    w = build_world(ctx)
    d = claim(ctx, w)["delivery"]["id"]
    for step in (dlv.start_transit, dlv.confirm_delivery):
        with pytest.raises(InvalidTransition):
            step(ctx, w.vols[0], d)                       # cannot skip ahead
    dlv.confirm_pickup(ctx, w.vols[0], d)
    assert dlv.confirm_pickup(ctx, w.vols[0], d)["status"] == "pickup_confirmed"   # repeat is a no-op
    with pytest.raises(InvalidTransition):
        dlv.confirm_delivery(ctx, w.vols[0], d)
    dlv.start_transit(ctx, w.vols[0], d); dlv.confirm_delivery(ctx, w.vols[0], d)
    dlv.confirm_delivery(ctx, w.vols[0], d)               # repeat must not move stock twice
    assert stock(ctx, w) == (2, 0, 8)
    with pytest.raises(InvalidTransition):
        dlv.confirm_pickup(ctx, w.vols[0], d)
    assert_invariants(ctx)


def test_only_assigned_volunteer_or_admin_can_progress_delivery(ctx):
    w = build_world(ctx)
    d = claim(ctx, w)["delivery"]["id"]
    for actor in (w.vols[1], w.sm, w.cm):
        with pytest.raises(Forbidden):
            dlv.confirm_pickup(ctx, actor, d)
    assert dlv.confirm_pickup(ctx, w.admin, d)["status"] == "pickup_confirmed"
    with pytest.raises(NotFound):
        dlv.confirm_pickup(ctx, w.admin, "ghost")


def test_receipt_rules_and_discrepancy(ctx):
    w = build_world(ctx)
    d = claim(ctx, w)["delivery"]["id"]
    with pytest.raises(InvalidTransition):
        dlv.confirm_receipt(ctx, w.sm, d, 8)               # not delivered yet
    dlv.confirm_pickup(ctx, w.vols[0], d); dlv.start_transit(ctx, w.vols[0], d); dlv.confirm_delivery(ctx, w.vols[0], d)
    for bad in (9, -1, 2.5, True):
        with pytest.raises(ValidationError):
            dlv.confirm_receipt(ctx, w.sm, d, bad)
    with pytest.raises(Forbidden):
        dlv.confirm_receipt(ctx, Actor("other", "shelter_manager", shelter_id="elsewhere"), d, 8)
    with pytest.raises(Forbidden):
        dlv.confirm_receipt(ctx, w.vols[0], d, 8)
    out = dlv.confirm_receipt(ctx, w.sm, d, 6, "2 blankets missing")
    assert (out["receipt_status"], out["received_qty"], out["receipt_note"]) == ("discrepancy", 6, "2 blankets missing")
    assert dlv.confirm_receipt(ctx, w.sm, d, 6)["receipt_status"] == "discrepancy"   # idempotent repeat
    with pytest.raises(Conflict):
        dlv.confirm_receipt(ctx, w.sm, d, 8)                                          # cannot silently change
    assert any(l["action"] == "receipt_discrepancy" for l in audit.list_logs(ctx, w.admin, "delivery", d))


def test_list_deliveries_is_role_scoped(ctx):
    w = build_world(ctx)
    claim(ctx, w, vol=0, qty=4, key="key-aaaaaaaa"); claim(ctx, w, vol=1, qty=4, key="key-bbbbbbbb")
    assert len(dlv.list_deliveries(ctx, w.vols[0])) == 1
    assert len(dlv.list_deliveries(ctx, w.sm)) == len(dlv.list_deliveries(ctx, w.cm)) == len(dlv.list_deliveries(ctx, w.admin)) == 2
    assert dlv.list_deliveries(ctx, Actor("zz", "shelter_manager", shelter_id="elsewhere")) == []


def test_audit_log_is_admin_only_and_ordered(ctx):
    w = build_world(ctx)
    claim(ctx, w)
    logs = audit.list_logs(ctx, w.admin)
    assert len(logs) >= 5 and [l["created_at"] for l in logs] == sorted((l["created_at"] for l in logs), reverse=True)
    with pytest.raises(Forbidden):
        audit.list_logs(ctx, w.sm)
