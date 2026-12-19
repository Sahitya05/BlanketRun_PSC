import pytest

from src.services import audit, inventory, registry, shelter_requests as reqs
from src.services.context import Actor
from src.utils.errors import Conflict, Forbidden, InsufficientStock, NotFound, ValidationError
from tests.conftest import assert_invariants, build_world, make_request


def test_register_donation_happy_path(ctx):
    w = build_world(ctx)
    d = w.donation
    assert (d["qty_total"], d["qty_available"], d["qty_reserved"], d["distributable"]) == (10, 10, 0, True)
    assert any(l["action"] == "registered" for l in audit.list_logs(ctx, w.admin, "donation", d["id"]))


@pytest.mark.parametrize("bad", [
    dict(quantity=0), dict(quantity=-5), dict(quantity=2.5), dict(quantity="10"), dict(category="weapons"),
    dict(condition="damaged"), dict(condition="unsafe"), dict(condition="excellent"), dict(centre_id="nope"),
    dict(image_keys=["a"] * 6), dict(image_keys="x"),
])
def test_register_donation_validation(ctx, bad):
    w = build_world(ctx)
    payload = {**dict(centre_id=w.centre["id"], category="socks", quantity=5, condition="good"), **bad}
    with pytest.raises((ValidationError, Forbidden)):  # a scoped manager naming a foreign/unknown centre is Forbidden (no ID probing)
        inventory.register_donation(ctx, w.cm, payload)


def test_damaged_items_rejected_with_clear_message(ctx):
    w = build_world(ctx)
    with pytest.raises(ValidationError, match="Damaged or unsafe"):
        inventory.register_donation(ctx, w.cm, dict(centre_id=w.centre["id"], category="socks", quantity=5, condition="Damaged"))


def test_needs_inspection_is_held_back_then_cleared_or_rejected(ctx):
    w = build_world(ctx)
    d = inventory.register_donation(ctx, w.cm, dict(centre_id=w.centre["id"], category="sweaters", quantity=12, condition="needs_inspection"))
    assert d["distributable"] is False
    ok = inventory.inspect_donation(ctx, w.cm, d["id"], "good")
    assert ok["distributable"] is True and ok["condition"] == "good"
    d2 = inventory.register_donation(ctx, w.cm, dict(centre_id=w.centre["id"], category="sweaters", quantity=12, condition="needs_inspection"))
    rej = inventory.inspect_donation(ctx, w.cm, d2["id"], "reject")
    assert (rej["qty_available"], rej["qty_discarded"], rej["distributable"]) == (0, 12, False)
    with pytest.raises(Conflict):
        inventory.inspect_donation(ctx, w.cm, d["id"], "good")  # already resolved
    assert_invariants(ctx)


def test_adjust_stock_up_down_and_never_negative(ctx):
    w = build_world(ctx)
    did = w.donation["id"]
    assert inventory.adjust_stock(ctx, w.cm, did, 5, "new batch")["qty_available"] == 15
    assert inventory.adjust_stock(ctx, w.cm, did, -15, "recount")["qty_available"] == 0
    with pytest.raises(InsufficientStock):
        inventory.adjust_stock(ctx, w.cm, did, -1, "oops")
    for bad in (0, 1.5, True, "3"):
        with pytest.raises(ValidationError):
            inventory.adjust_stock(ctx, w.cm, did, bad, "x")
    assert_invariants(ctx)


def test_manager_cannot_touch_other_centre_or_roles(ctx):
    w = build_world(ctx)
    other = registry.create_centre(ctx, w.admin, dict(name="Other", address="a", city="b", lat=1, lng=1, contact_name="c", contact_phone="1"))
    with pytest.raises(Forbidden):
        inventory.register_donation(ctx, Actor("x", "centre_manager", centre_id=other["id"]), dict(centre_id=w.centre["id"], category="socks", quantity=5, condition="good"))
    with pytest.raises(Forbidden):
        inventory.adjust_stock(ctx, w.vols[0], w.donation["id"], 1, "x")
    with pytest.raises(Forbidden):
        inventory.adjust_stock(ctx, w.sm, w.donation["id"], 1, "x")
    with pytest.raises(Forbidden):
        registry.create_centre(ctx, w.cm, dict(name="n", address="a", city="b", lat=1, lng=1, contact_name="c", contact_phone="1"))
    with pytest.raises(Forbidden):
        audit.list_logs(ctx, w.vols[0])


def test_centre_manager_list_is_scoped(ctx):
    w = build_world(ctx)
    other = registry.create_centre(ctx, w.admin, dict(name="Other", address="a", city="b", lat=1, lng=1, contact_name="c", contact_phone="1"))
    inventory.register_donation(ctx, w.admin, dict(centre_id=other["id"], category="socks", quantity=5, condition="good"))
    assert len(inventory.list_donations(ctx, w.cm)) == 1
    assert len(inventory.list_donations(ctx, w.admin)) == 2


def test_registry_validation_and_users(ctx):
    w = build_world(ctx)
    with pytest.raises(ValidationError):
        registry.create_shelter(ctx, w.admin, dict(name="n", address="a", city="b", lat=999, lng=1, contact_name="c", contact_phone="1"))
    with pytest.raises(ValidationError):
        registry.create_user(ctx, w.admin, dict(name="n", email="a@b.c", role="centre_manager"))
    with pytest.raises(ValidationError):
        registry.create_user(ctx, w.admin, dict(name="n", email="a@b.c", role="superuser"))
    u = registry.create_user(ctx, w.admin, dict(name="Vol", email="VOL@Demo.Invalid", role="volunteer"))
    assert u["email"] == "vol@demo.invalid"
    assert [x["id"] for x in registry.list_users(ctx, w.admin, "volunteer")] == [u["id"]]
    assert registry.set_user_role(ctx, w.admin, u["id"], "admin")["role"] == "admin"
    s = registry.update_shelter(ctx, w.sm, w.shelter["id"], dict(capacity=55))
    assert s["capacity"] == 55
    with pytest.raises(Forbidden):
        registry.update_shelter(ctx, Actor("zz", "shelter_manager", shelter_id="other"), w.shelter["id"], dict(capacity=1))


# -- shelter requests ----------------------------------------------------------------------
def test_request_creation_and_validation(ctx):
    w = build_world(ctx)
    r = w.request
    assert (r["qty_needed"], r["qty_open"], r["status"]) == (8, 8, "open")
    for bad in (dict(quantity=0), dict(urgency="whenever"), dict(category="x")):
        with pytest.raises(ValidationError):
            reqs.create_request(ctx, w.sm, {**dict(shelter_id=w.shelter["id"], category="blankets", quantity=5, urgency="high"), **bad})
    with pytest.raises(Forbidden):
        reqs.create_request(ctx, w.vols[0], dict(shelter_id=w.shelter["id"], category="blankets", quantity=5, urgency="high"))
    with pytest.raises(Forbidden):
        reqs.create_request(ctx, w.sm, dict(shelter_id="nope", category="blankets", quantity=5, urgency="high"))
    with pytest.raises(NotFound):  # admins may target any id, so a missing shelter is reported as such
        reqs.create_request(ctx, w.admin, dict(shelter_id="nope", category="blankets", quantity=5, urgency="high"))
    with pytest.raises(NotFound):
        inventory.register_donation(ctx, w.admin, dict(centre_id="nope", category="socks", quantity=5, condition="good"))


def test_update_request_quantity_cannot_go_below_committed(ctx):
    from src.services import reservations
    w = build_world(ctx)
    reservations.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=5, idempotency_key="key-00000001")
    up = reqs.update_request(ctx, w.sm, w.request["id"], dict(quantity=12, urgency="high", notes="more"))
    assert (up["qty_needed"], up["qty_open"], up["urgency"]) == (12, 7, "high")
    with pytest.raises(Conflict):
        reqs.update_request(ctx, w.sm, w.request["id"], dict(quantity=4))
    assert reqs.update_request(ctx, w.sm, w.request["id"], dict(quantity=5))["qty_open"] == 0
    assert_invariants(ctx)


def test_cancel_request_blocked_while_reserved(ctx):
    from src.services import reservations
    w = build_world(ctx)
    b = reservations.claim(ctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=3, idempotency_key="key-00000001")
    with pytest.raises(Conflict):
        reqs.cancel_request(ctx, w.sm, w.request["id"])
    reservations.cancel(ctx, w.vols[0], b["reservation"]["id"])
    assert reqs.cancel_request(ctx, w.sm, w.request["id"])["status"] == "cancelled"
    assert reqs.cancel_request(ctx, w.sm, w.request["id"])["status"] == "cancelled"  # idempotent


def test_approval_workflow(ctx):
    import dataclasses
    ctx.config = dataclasses.replace(ctx.config, require_request_approval=True)
    w = build_world(ctx)
    from src.services import matching
    assert w.request["status"] == "pending_approval"
    assert matching.matches_for_request(ctx, w.request["id"]) == []          # not matchable until approved
    with pytest.raises(Forbidden):
        reqs.approve_request(ctx, w.sm, w.request["id"])
    assert reqs.approve_request(ctx, w.admin, w.request["id"])["status"] == "open"
    assert len(matching.matches_for_request(ctx, w.request["id"])) == 1
    with pytest.raises(Conflict):
        reqs.reject_request(ctx, w.admin, w.request["id"])
    r2 = make_request(ctx, w, 5)
    assert reqs.reject_request(ctx, w.admin, r2["id"])["status"] == "rejected"


def test_list_requests_scoping_and_filters(ctx):
    w = build_world(ctx)
    other = registry.create_shelter(ctx, w.admin, dict(name="Other", address="a", city="b", lat=1, lng=1, contact_name="c", contact_phone="1"))
    reqs.create_request(ctx, w.admin, dict(shelter_id=other["id"], category="socks", quantity=5, urgency="low"))
    assert len(reqs.list_requests(ctx, w.admin)) == 2
    assert [r["id"] for r in reqs.list_requests(ctx, w.sm)] == [w.request["id"]]             # shelter managers only see their own
    assert [r["id"] for r in reqs.list_requests(ctx, w.sm, shelter_id=other["id"])] == [w.request["id"]]
    assert len(reqs.list_requests(ctx, w.vols[0], status="open")) == 2 and reqs.list_requests(ctx, w.admin, status="rejected") == []
