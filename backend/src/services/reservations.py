"""Concurrency-safe stock reservation.

claim() commits ONE atomic transaction touching six records:
  donation  : qty_available -= q, qty_reserved += q      (only if qty_available >= q and distributable)
  request   : qty_open -= q,      qty_reserved += q      (only if request is open and qty_open >= q)
  reservation + delivery + idempotency marker + audit log (all created, or nothing happens)
Conditions are evaluated by the store at write time, so two simultaneous claims can never both succeed
against the same stock. Frontend/pre-checks here only exist to give friendly error messages."""
import hashlib
from datetime import timedelta

from ..models.entities import Delivery, Reservation
from ..models.enums import DeliveryStatus, ReservationStatus, Role
from ..repositories.base import Put, TransactionFailed, Update
from ..utils.clock import iso
from ..utils.errors import (ConcurrencyError, Conflict, Forbidden, IdempotencyConflict, InsufficientStock,
                            InvalidTransition, NotFound, RequestNotOpen, ValidationError)
from ..utils.geo import haversine_km
from ..utils.ids import new_id
from ..utils.validation import positive_int, text
from . import audit, notifications
from .context import SYSTEM, Actor, Context
from .matching import ineligible_reason
from .permissions import require_role

IDEMPOTENCY_TTL_HOURS = 24


def _bundle(ctx: Context, reservation_id: str, replayed: bool) -> dict:
    res = ctx.store.get("reservations", reservation_id)
    return {"reservation": res, "delivery": ctx.store.get("deliveries", res["delivery_id"]), "replayed": replayed}


def _replay(ctx: Context, idem: dict, fingerprint: str) -> dict:
    if idem["fingerprint"] != fingerprint:
        raise IdempotencyConflict("This idempotency key was already used for a different claim")
    return _bundle(ctx, idem["reservation_id"], True)


def claim(ctx: Context, actor: Actor, *, donation_id: str, request_id: str, qty: int, idempotency_key: str) -> dict:
    require_role(actor, Role.VOLUNTEER)
    qty = positive_int(qty, "qty")
    key = text(idempotency_key, "idempotency_key", max_len=100)
    if len(key) < 8:
        raise ValidationError("idempotency_key must be at least 8 characters", field="idempotency_key")
    idem_id = f"{actor.user_id}#claim#{key}"
    fingerprint = hashlib.sha256(f"{donation_id}|{request_id}|{qty}".encode()).hexdigest()

    if existing := ctx.store.get("idempotency", idem_id):  # retry of an earlier request
        return _replay(ctx, existing, fingerprint)

    donation, request = ctx.store.get("donations", donation_id), ctx.store.get("requests", request_id)
    if not donation or not request:
        raise NotFound("Donation or request not found")
    if reason := ineligible_reason(donation, request):
        if existing := ctx.store.get("idempotency", idem_id):  # a concurrent duplicate of THIS request just committed
            return _replay(ctx, existing, fingerprint)
        kind = {"no stock available": InsufficientStock, "request is not open": RequestNotOpen,
                "request is already fully covered": RequestNotOpen}.get(reason, Conflict)
        raise kind(f"This donation cannot be claimed for this request: {reason}", reason=reason)
    centre, shelter = ctx.store.get("centres", donation["centre_id"]), ctx.store.get("shelters", request["shelter_id"])
    now = ctx.now()
    demo = bool(donation.get("is_seed") or request.get("is_seed"))   # anything built on demo stock/requests is demo data
    res_id, del_id = new_id("res"), new_id("dlv")
    stamp = iso(now)
    res = Reservation(
        id=res_id, donation_id=donation_id, request_id=request_id, delivery_id=del_id, centre_id=centre["id"],
        shelter_id=shelter["id"], volunteer_id=actor.user_id, qty=qty, status=ReservationStatus.ACTIVE.value,
        idempotency_key=key, expires_at=iso(now + timedelta(minutes=ctx.config.reservation_ttl_minutes)),
        created_at=stamp, updated_at=stamp, is_seed=demo,
    )
    dlv = Delivery(
        id=del_id, reservation_id=res_id, donation_id=donation_id, request_id=request_id, centre_id=centre["id"],
        shelter_id=shelter["id"], volunteer_id=actor.user_id, category=donation["category"], qty=qty,
        status=DeliveryStatus.RESERVED.value, distance_km=round(haversine_km(centre["lat"], centre["lng"], shelter["lat"], shelter["lng"]), 2),
        created_at=stamp, updated_at=stamp, is_seed=demo,
    )
    ops = [
        Update("donations", donation_id, set={"updated_at": stamp}, add={"qty_available": -qty, "qty_reserved": qty},
               at_least={"qty_available": qty}, expect={"distributable": True}),                       # 0
        Update("requests", request_id, set={"updated_at": stamp}, add={"qty_open": -qty, "qty_reserved": qty},
               at_least={"qty_open": qty}, expect={"status": "open"}),                                 # 1
        Put("reservations", res.to_item()),                                                            # 2
        Put("deliveries", dlv.to_item()),                                                              # 3
        Put("idempotency", {"id": idem_id, "fingerprint": fingerprint, "reservation_id": res_id, "created_at": stamp,
                            "ttl": int((now + timedelta(hours=IDEMPOTENCY_TTL_HOURS)).timestamp())}),   # 4
        audit.entry(ctx, actor.user_id, "reservation", res_id, "claimed", donation_id=donation_id, request_id=request_id, qty=qty),
    ]
    try:
        ctx.store.transact(ops)
    except TransactionFailed as e:
        outcome = _claim_failure(ctx, e, idem_id, fingerprint, donation_id, request_id, qty)
        if isinstance(outcome, dict):  # a racing duplicate of this same idempotent request won
            return outcome
        raise outcome
    bundle = _bundle(ctx, res_id, False)
    notifications.notify_reservation_claimed(ctx, bundle["reservation"], bundle["delivery"])
    return bundle


def _claim_failure(ctx, e, idem_id, fingerprint, donation_id, request_id, qty):
    if idem := ctx.store.get("idempotency", idem_id):  # duplicate of a request that already succeeded
        return _replay(ctx, idem, fingerprint)
    if e.index == 0:
        d = ctx.store.get("donations", donation_id) or {}
        if not d.get("distributable", True):
            return Conflict("This donation is not cleared for distribution")
        return InsufficientStock(f"Only {d.get('qty_available', 0)} items are available; requested {qty}", available=d.get("qty_available", 0))
    if e.index == 1:
        r = ctx.store.get("requests", request_id) or {}
        if r.get("status") != "open":
            return RequestNotOpen("This shelter request is no longer open")
        return Conflict(f"The shelter only still needs {r.get('qty_open', 0)} items", still_needed=r.get("qty_open", 0))
    return ConcurrencyError("The claim could not be completed; please retry")


def _release(ctx: Context, res: dict, *, res_status: str, dlv_status: str, actor_id: str, action: str, reason: str = None) -> dict:
    q, stamp = res["qty"], ctx.now_iso()
    sets = {"status": res_status, "updated_at": stamp}
    if reason:
        sets["cancel_reason"] = reason
    ctx.store.transact([
        Update("reservations", res["id"], set=sets, expect={"status": "active"}),
        Update("donations", res["donation_id"], set={"updated_at": stamp}, add={"qty_available": q, "qty_reserved": -q}, at_least={"qty_reserved": q}),
        Update("requests", res["request_id"], set={"updated_at": stamp}, add={"qty_open": q, "qty_reserved": -q}, at_least={"qty_reserved": q}),
        Update("deliveries", res["delivery_id"], set={"status": dlv_status, "updated_at": stamp}, expect={"status": "reserved"}),
        audit.entry(ctx, actor_id, "reservation", res["id"], action, qty=q, reason=reason),
    ])
    return ctx.store.get("reservations", res["id"])


def cancel(ctx: Context, actor: Actor, reservation_id: str, reason: str = "cancelled by user") -> dict:
    """Release reserved stock back to inventory. Idempotent. Only possible before pickup is confirmed."""
    res = ctx.store.get("reservations", reservation_id)
    if not res:
        raise NotFound("Reservation not found")
    if not (actor.role == Role.ADMIN.value or (actor.role == Role.VOLUNTEER.value and actor.user_id == res["volunteer_id"])):
        raise Forbidden("Only the volunteer who made the claim (or an admin) can cancel it")
    if res["status"] == ReservationStatus.CANCELLED.value:
        return res
    try:
        cancelled = _release(ctx, res, res_status="cancelled", dlv_status="cancelled", actor_id=actor.user_id,
                             action="cancelled", reason=text(reason, "reason", max_len=200))
        notifications.notify_reservation_cancelled(ctx, cancelled)
        return cancelled
    except TransactionFailed:
        cur = ctx.store.get("reservations", reservation_id)
        if cur["status"] == ReservationStatus.CANCELLED.value:
            return cur
        raise InvalidTransition(f"A reservation that is {cur['status']} can no longer be cancelled", status=cur["status"])


def expire_due(ctx: Context) -> list[str]:
    """Release stock held by un-collected reservations past their expiry. Safe to run repeatedly/concurrently."""
    expired = []
    for res in ctx.store.due_reservations(ctx.now_iso()):
        try:
            exp_rec = _release(ctx, res, res_status="expired", dlv_status="expired", actor_id=SYSTEM.user_id, action="expired")
            expired.append(res["id"])
            notifications.notify_reservation_expired(ctx, exp_rec)
        except TransactionFailed:
            continue  # already collected/cancelled/expired by someone else
    return expired
