"""Donation registration and stock management.
Invariant per donation: qty_total == qty_available + qty_reserved + qty_delivered + qty_discarded."""
from typing import Optional

from ..models.entities import Donation
from ..models.enums import Category, Condition, Role
from ..repositories.base import Put, TransactionFailed, Update
from ..utils.errors import Conflict, Forbidden, InsufficientStock, NotFound, ValidationError
from ..utils.ids import new_id
from ..utils.validation import choice, positive_int, text
from . import audit, notifications, uploads
from .context import Actor, Context
from .permissions import require_centre_access, require_role

DISTRIBUTABLE = {Condition.NEW.value, Condition.GOOD.value}
UNSAFE_WORDS = {"damaged", "unsafe", "broken", "torn", "soiled", "contaminated"}


def register_donation(ctx: Context, actor: Actor, data: dict) -> dict:
    require_role(actor, Role.ADMIN, Role.CENTRE_MANAGER)
    centre_id = text(data.get("centre_id"), "centre_id")
    require_centre_access(actor, centre_id)
    if not ctx.store.get("centres", centre_id):
        raise NotFound("Collection centre not found")
    raw = data.get("condition")
    if isinstance(raw, str) and raw.strip().lower() in UNSAFE_WORDS:
        raise ValidationError("Damaged or unsafe items cannot be registered as usable donations", field="condition")
    condition = choice(raw, Condition, "condition")
    qty = positive_int(data.get("quantity"), "quantity")
    raw_images = data.get("image_keys")
    images = [] if raw_images is None else raw_images
    if not isinstance(images, list) or len(images) > 5 or not all(isinstance(i, str) and 0 < len(i) <= 300 for i in images):
        raise ValidationError("image_keys must be a list of up to 5 upload keys", field="image_keys")
    now = ctx.now_iso()
    don_id = new_id("don")
    link_ops = uploads.prepare_donation_image_links(ctx, centre_id, don_id, images) if images else []
    d = Donation(
        id=don_id, centre_id=centre_id, category=choice(data.get("category"), Category, "category"),
        description=text(data.get("description"), "description", max_len=500, required=False),
        size=text(data.get("size"), "size", max_len=20, required=False), condition=condition,
        distributable=condition in DISTRIBUTABLE, qty_total=qty, qty_available=qty,
        image_keys=images, created_by=actor.user_id, created_at=now, updated_at=now,
        is_seed=bool(data.get("is_seed", False)),
    )
    try:
        ctx.store.transact([Put("donations", d.to_item()),
                            *link_ops,
                            audit.entry(ctx, actor.user_id, "donation", d.id, "registered", qty=qty, condition=condition, category=d.category)])
    except TransactionFailed:
        raise Conflict("One or more images were modified or already attached; please retry")
    item = d.to_item()
    notifications.notify_donation(ctx, item)
    return item


def _owned_donation(ctx: Context, actor: Actor, donation_id: str) -> dict:
    require_role(actor, Role.ADMIN, Role.CENTRE_MANAGER)
    d = ctx.store.get("donations", donation_id)
    if not d:
        raise NotFound("Donation not found")
    require_centre_access(actor, d["centre_id"])
    return d


def adjust_stock(ctx: Context, actor: Actor, donation_id: str, delta: int, reason: str) -> dict:
    """Add (delta>0) or remove (delta<0) *available* stock. Reserved/delivered stock is never touched."""
    if isinstance(delta, bool) or not isinstance(delta, int) or delta == 0 or abs(delta) > 100_000:
        raise ValidationError("delta must be a non-zero whole number", field="delta")
    reason = text(reason, "reason", max_len=200)
    _owned_donation(ctx, actor, donation_id)
    try:
        ctx.store.transact([
            Update("donations", donation_id, set={"updated_at": ctx.now_iso()},
                   add={"qty_available": delta, "qty_total": delta}, at_least={"qty_available": -delta} if delta < 0 else {}),
            audit.entry(ctx, actor.user_id, "donation", donation_id, "stock_adjusted", delta=delta, reason=reason),
        ])
    except TransactionFailed:
        raise InsufficientStock("Cannot remove more than the currently available stock")
    return ctx.store.get("donations", donation_id)


def inspect_donation(ctx: Context, actor: Actor, donation_id: str, outcome: str) -> dict:
    """Resolve a 'needs_inspection' donation: approve as new/good, or reject (discard all available units)."""
    d = _owned_donation(ctx, actor, donation_id)
    if outcome not in {"new", "good", "reject"}:
        raise ValidationError("outcome must be one of: new, good, reject", field="outcome")
    if d["condition"] != Condition.NEEDS_INSPECTION.value:
        raise Conflict("Only donations awaiting inspection can be inspected")
    now = ctx.now_iso()
    if outcome == "reject":
        n = d["qty_available"]
        op = Update("donations", donation_id, set={"updated_at": now}, add={"qty_available": -n, "qty_discarded": n},
                    expect={"condition": "needs_inspection"}, at_least={"qty_available": n})
    else:
        op = Update("donations", donation_id, set={"condition": outcome, "distributable": True, "updated_at": now},
                    expect={"condition": "needs_inspection"})
    try:
        ctx.store.transact([op, audit.entry(ctx, actor.user_id, "donation", donation_id, "inspected", outcome=outcome)])
    except TransactionFailed:
        raise Conflict("Donation changed while being inspected; please retry")
    updated = ctx.store.get("donations", donation_id)
    notifications.notify_donation_inspected(ctx, updated, outcome)
    return updated


def list_donations(ctx: Context, actor: Actor, centre_id: Optional[str] = None) -> list[dict]:
    require_role(actor, Role.ADMIN, Role.CENTRE_MANAGER)
    if actor.role == Role.CENTRE_MANAGER.value:
        if not actor.centre_id:
            raise Forbidden("Your account is not linked to a collection centre")
        centre_id = actor.centre_id
    rows = ctx.store.query("donations", "centre_id", centre_id) if centre_id else ctx.store.scan("donations")
    return sorted(rows, key=lambda r: (r["created_at"], r["id"]), reverse=True)
