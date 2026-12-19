"""Delivery lifecycle: reserved -> pickup_confirmed -> in_transit -> delivered (+ shelter receipt confirmation).
Every transition is one atomic transaction guarded by the expected current status, so it is safe under
concurrency and idempotent (repeating a completed step returns the current record)."""
from typing import Optional

from ..models.enums import DeliveryStatus as S, Role
from ..repositories.base import TransactionFailed, Update
from ..utils.errors import Conflict, Forbidden, InvalidTransition, NotFound, ValidationError
from ..utils.validation import text
from . import audit, notifications
from .context import Actor, Context
from .permissions import require_role, require_shelter_access

ALLOWED = {
    S.AVAILABLE.value: {S.RESERVED.value},
    S.RESERVED.value: {S.PICKUP_CONFIRMED.value, S.CANCELLED.value, S.EXPIRED.value},
    S.PICKUP_CONFIRMED.value: {S.IN_TRANSIT.value},
    S.IN_TRANSIT.value: {S.DELIVERED.value},
    S.DELIVERED.value: set(), S.CANCELLED.value: set(), S.EXPIRED.value: set(),
}


def can_transition(current: str, target: str) -> bool:
    return target in ALLOWED.get(current, set())


def _own_delivery(ctx: Context, actor: Actor, delivery_id: str) -> dict:
    d = ctx.store.get("deliveries", delivery_id)
    if not d:
        raise NotFound("Delivery not found")
    if not (actor.role == Role.ADMIN.value or (actor.role == Role.VOLUNTEER.value and actor.user_id == d["volunteer_id"])):
        raise Forbidden("Only the assigned volunteer (or an admin) can update this delivery")
    return d


def _advance(ctx: Context, actor: Actor, delivery_id: str, target: str, ops_for) -> dict:
    d = _own_delivery(ctx, actor, delivery_id)
    if d["status"] == target:
        return d  # idempotent repeat
    if not can_transition(d["status"], target):
        raise InvalidTransition(f"Cannot move a delivery from {d['status']} to {target}", current=d["status"], target=target)
    stamp = ctx.now_iso()
    try:
        ctx.store.transact(ops_for(d, stamp) + [audit.entry(ctx, actor.user_id, "delivery", delivery_id, target, qty=d["qty"])])
    except TransactionFailed:
        cur = ctx.store.get("deliveries", delivery_id)
        if cur["status"] == target:
            return cur
        raise InvalidTransition(f"Delivery is {cur['status']}; it cannot move to {target}", current=cur["status"], target=target)
    updated = ctx.store.get("deliveries", delivery_id)
    notifications.notify_delivery_stage(ctx, updated, target)
    return updated


def confirm_pickup(ctx: Context, actor: Actor, delivery_id: str) -> dict:
    return _advance(ctx, actor, delivery_id, S.PICKUP_CONFIRMED.value, lambda d, t: [
        # Reservation leaves 'active' => it can no longer expire; stock stays reserved until delivery.
        Update("reservations", d["reservation_id"], set={"status": "collected", "updated_at": t}, expect={"status": "active"}),
        Update("deliveries", d["id"], set={"status": S.PICKUP_CONFIRMED.value, "pickup_confirmed_at": t, "updated_at": t}, expect={"status": S.RESERVED.value}),
    ])


def start_transit(ctx: Context, actor: Actor, delivery_id: str) -> dict:
    return _advance(ctx, actor, delivery_id, S.IN_TRANSIT.value, lambda d, t: [
        Update("deliveries", d["id"], set={"status": S.IN_TRANSIT.value, "in_transit_at": t, "updated_at": t}, expect={"status": S.PICKUP_CONFIRMED.value}),
    ])


def confirm_delivery(ctx: Context, actor: Actor, delivery_id: str) -> dict:
    def ops(d, t):
        q = d["qty"]
        return [
            Update("reservations", d["reservation_id"], set={"status": "fulfilled", "updated_at": t}, expect={"status": "collected"}),
            Update("donations", d["donation_id"], set={"updated_at": t}, add={"qty_reserved": -q, "qty_delivered": q}, at_least={"qty_reserved": q}),
            Update("requests", d["request_id"], set={"updated_at": t}, add={"qty_reserved": -q, "qty_delivered": q}, at_least={"qty_reserved": q}),
            Update("deliveries", d["id"], set={"status": S.DELIVERED.value, "delivered_at": t, "updated_at": t}, expect={"status": S.IN_TRANSIT.value}),
        ]
    result = _advance(ctx, actor, delivery_id, S.DELIVERED.value, ops)
    req = ctx.store.get("requests", result["request_id"])
    if req["status"] == "open" and req["qty_open"] == 0 and req["qty_reserved"] == 0:
        ctx.store.update("requests", req["id"], {"status": "fulfilled", "updated_at": ctx.now_iso()})  # monotonic; safe to repeat
    return result


def confirm_receipt(ctx: Context, actor: Actor, delivery_id: str, received_qty: int, note: Optional[str] = None) -> dict:
    """Shelter confirms what arrived. received_qty < delivered qty (or a note) is recorded as a discrepancy."""
    require_role(actor, Role.ADMIN, Role.SHELTER_MANAGER)
    d = ctx.store.get("deliveries", delivery_id)
    if not d:
        raise NotFound("Delivery not found")
    require_shelter_access(actor, d["shelter_id"])
    if isinstance(received_qty, bool) or not isinstance(received_qty, int) or not 0 <= received_qty <= d["qty"]:
        raise ValidationError(f"received_qty must be a whole number between 0 and {d['qty']}", field="received_qty")
    note = text(note, "note", max_len=500, required=False)
    if d["status"] != S.DELIVERED.value:
        raise InvalidTransition("Receipt can only be confirmed after the volunteer marks the delivery as delivered", current=d["status"])
    if d["receipt_status"] != "pending":
        if d.get("received_qty") == received_qty:
            return d  # idempotent repeat
        raise Conflict("Receipt for this delivery was already confirmed with a different quantity")
    status = "discrepancy" if received_qty != d["qty"] else "confirmed"
    t = ctx.now_iso()
    try:
        ctx.store.transact([
            Update("deliveries", delivery_id, set={"receipt_status": status, "received_qty": received_qty, "receipt_note": note, "receipt_at": t, "updated_at": t},
                   expect={"status": S.DELIVERED.value, "receipt_status": "pending"}),
            audit.entry(ctx, actor.user_id, "delivery", delivery_id, f"receipt_{status}", expected=d["qty"], received=received_qty, note=note),
        ])
    except TransactionFailed:
        raise Conflict("Receipt was just confirmed by another request")
    updated = ctx.store.get("deliveries", delivery_id)
    notifications.notify_delivery_receipt(ctx, updated)
    return updated


def list_deliveries(ctx: Context, actor: Actor, status: Optional[str] = None) -> list[dict]:
    """Role-scoped delivery list: volunteers see their own, managers see their centre/shelter, admins see all."""
    s = ctx.store
    if actor.role == Role.VOLUNTEER.value:
        rows = s.query("deliveries", "volunteer_id", actor.user_id)
    elif actor.role == Role.SHELTER_MANAGER.value:
        rows = s.query("deliveries", "shelter_id", actor.shelter_id)
    elif actor.role == Role.CENTRE_MANAGER.value:
        rows = s.query("deliveries", "centre_id", actor.centre_id)
    elif actor.role == Role.ADMIN.value:
        rows = s.scan("deliveries")
    else:
        raise Forbidden("You do not have permission to view deliveries")
    if status:
        rows = [r for r in rows if r["status"] == status]
    return sorted(rows, key=lambda r: (r["created_at"], r["id"]), reverse=True)
