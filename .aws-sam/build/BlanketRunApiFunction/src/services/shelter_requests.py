"""Shelter requirement requests. Invariant: qty_needed == qty_open + qty_reserved + qty_delivered."""
from typing import Optional

from ..models.entities import ShelterRequest
from ..models.enums import Category, RequestStatus, Role, Urgency
from ..repositories.base import Put, TransactionFailed, Update
from ..utils.errors import Conflict, Forbidden, NotFound, ValidationError
from ..utils.ids import new_id
from ..utils.validation import choice, positive_int, text
from . import audit, notifications
from .context import Actor, Context
from .permissions import require_role, require_shelter_access

_LIVE = {RequestStatus.OPEN.value, RequestStatus.PENDING_APPROVAL.value}


def create_request(ctx: Context, actor: Actor, data: dict) -> dict:
    require_role(actor, Role.ADMIN, Role.SHELTER_MANAGER)
    shelter_id = text(data.get("shelter_id"), "shelter_id")
    require_shelter_access(actor, shelter_id)
    if not ctx.store.get("shelters", shelter_id):
        raise NotFound("Shelter not found")
    qty = positive_int(data.get("quantity"), "quantity")
    now = ctx.now_iso()
    r = ShelterRequest(
        id=new_id("req"), shelter_id=shelter_id, category=choice(data.get("category"), Category, "category"),
        size=text(data.get("size"), "size", max_len=20, required=False), urgency=choice(data.get("urgency"), Urgency, "urgency"),
        qty_needed=qty, qty_open=qty,
        status=(RequestStatus.PENDING_APPROVAL if ctx.config.require_request_approval else RequestStatus.OPEN).value,
        notes=text(data.get("notes"), "notes", max_len=500, required=False),
        created_by=actor.user_id, created_at=now, updated_at=now, is_seed=bool(data.get("is_seed", False)),
    )
    ctx.store.transact([Put("requests", r.to_item()),
                        audit.entry(ctx, actor.user_id, "request", r.id, "created", qty=qty, urgency=r.urgency, category=r.category)])
    item = r.to_item()
    notifications.notify_shelter_request(ctx, item)
    return item


def _get_for_shelter(ctx: Context, actor: Actor, request_id: str) -> dict:
    require_role(actor, Role.ADMIN, Role.SHELTER_MANAGER)
    r = ctx.store.get("requests", request_id)
    if not r:
        raise NotFound("Request not found")
    require_shelter_access(actor, r["shelter_id"])
    return r


def update_request(ctx: Context, actor: Actor, request_id: str, data: dict) -> dict:
    """Update urgency, notes and/or required quantity (never below what is already reserved/delivered)."""
    r = _get_for_shelter(ctx, actor, request_id)
    if r["status"] not in _LIVE:
        raise Conflict("Only open requests can be updated")
    sets, add, at_least = {"updated_at": ctx.now_iso()}, {}, {}
    if "urgency" in data:
        sets["urgency"] = choice(data["urgency"], Urgency, "urgency")
    if "notes" in data:
        sets["notes"] = text(data["notes"], "notes", max_len=500, required=False)
    if "quantity" in data:
        delta = positive_int(data["quantity"], "quantity") - r["qty_needed"]
        if delta:
            add = {"qty_needed": delta, "qty_open": delta}
            if delta < 0:
                at_least = {"qty_open": -delta}  # cannot drop below what is already committed
    try:
        ctx.store.transact([Update("requests", request_id, set=sets, add=add, at_least=at_least, expect={"status": r["status"]}),
                            audit.entry(ctx, actor.user_id, "request", request_id, "updated", changes=sorted(sets.keys() | add.keys()))])
    except TransactionFailed:
        raise Conflict("Quantity cannot go below the amount already reserved or delivered")
    return ctx.store.get("requests", request_id)


def cancel_request(ctx: Context, actor: Actor, request_id: str) -> dict:
    r = _get_for_shelter(ctx, actor, request_id)
    if r["status"] == RequestStatus.CANCELLED.value:
        return r
    try:
        ctx.store.transact([Update("requests", request_id, set={"status": "cancelled", "updated_at": ctx.now_iso()},
                                   expect={"status": r["status"], "qty_reserved": 0}),
                            audit.entry(ctx, actor.user_id, "request", request_id, "cancelled")])
    except TransactionFailed:
        raise Conflict("A request with active reservations cannot be cancelled; cancel the pickups first")
    return ctx.store.get("requests", request_id)


def _review(ctx: Context, actor: Actor, request_id: str, new_status: str, action: str) -> dict:
    require_role(actor, Role.ADMIN)
    try:
        ctx.store.transact([Update("requests", request_id, set={"status": new_status, "updated_at": ctx.now_iso()},
                                   expect={"status": RequestStatus.PENDING_APPROVAL.value}),
                            audit.entry(ctx, actor.user_id, "request", request_id, action)])
    except TransactionFailed:
        if not ctx.store.get("requests", request_id):
            raise NotFound("Request not found")
        raise Conflict("Only requests pending approval can be approved or rejected")
    return ctx.store.get("requests", request_id)


def approve_request(ctx, actor, request_id):
    req_rec = _review(ctx, actor, request_id, "open", "approved")
    notifications.notify_request_approved(ctx, req_rec)
    return req_rec
def reject_request(ctx, actor, request_id): return _review(ctx, actor, request_id, "rejected", "rejected")


def list_requests(ctx: Context, actor: Actor, shelter_id: Optional[str] = None, status: Optional[str] = None) -> list[dict]:
    require_role(actor, Role.ADMIN, Role.SHELTER_MANAGER, Role.CENTRE_MANAGER, Role.VOLUNTEER)
    if actor.role == Role.SHELTER_MANAGER.value:
        if not actor.shelter_id:
            raise Forbidden("Your account is not linked to a shelter")
        shelter_id = actor.shelter_id
    rows = ctx.store.query("requests", "shelter_id", shelter_id) if shelter_id else ctx.store.scan("requests")
    if actor.role in (Role.VOLUNTEER.value, Role.CENTRE_MANAGER.value):
        rows = [r for r in rows if r["status"] == RequestStatus.OPEN.value]  # live demand only
    if status:
        rows = [r for r in rows if r["status"] == status]
    return sorted(rows, key=lambda r: (r["created_at"], r["id"]), reverse=True)
