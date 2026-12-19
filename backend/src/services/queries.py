"""Authorised reads. Object-level rule: an actor who may not see a record gets NotFound (never Forbidden),
so record ids cannot be probed (IDOR / enumeration)."""
from typing import Optional

from ..models.enums import Role
from ..utils.errors import NotFound
from .context import Actor, Context
from .matching import Match

A, CM, SM, V = (Role.ADMIN.value, Role.CENTRE_MANAGER.value, Role.SHELTER_MANAGER.value, Role.VOLUNTEER.value)
_PUBLIC_PLACE = ("id", "name", "address", "city", "lat", "lng")


def _visible_logistics(actor: Actor, rec: dict) -> bool:
    """Deliveries and reservations: admin, assigned volunteer, and the managers of the two places involved."""
    return (actor.role == A or (actor.role == V and actor.user_id == rec["volunteer_id"])
            or (actor.role == SM and actor.shelter_id == rec["shelter_id"]) or (actor.role == CM and actor.centre_id == rec["centre_id"]))


def get_donation(ctx: Context, actor: Actor, donation_id: str) -> dict:
    d = ctx.store.get("donations", donation_id)
    if not d or not (actor.role == A or (actor.role == CM and actor.centre_id == d["centre_id"])):
        raise NotFound("Donation not found")
    return d


def get_request(ctx: Context, actor: Actor, request_id: str) -> dict:
    r = ctx.store.get("requests", request_id)
    if r:
        owner = actor.role == A or (actor.role == SM and actor.shelter_id == r["shelter_id"])
        open_to_all = actor.role in (CM, V) and r["status"] == "open"   # centres/volunteers see live demand only
        if owner or open_to_all:
            return r
    raise NotFound("Request not found")


def get_delivery(ctx: Context, actor: Actor, delivery_id: str) -> dict:
    d = ctx.store.get("deliveries", delivery_id)
    if not d or not _visible_logistics(actor, d):
        raise NotFound("Delivery not found")
    return d


def get_reservation(ctx: Context, actor: Actor, reservation_id: str) -> dict:
    r = ctx.store.get("reservations", reservation_id)
    if not r or not _visible_logistics(actor, r):
        raise NotFound("Reservation not found")
    return {k: v for k, v in r.items() if k != "idempotency_key"}


def list_reservations(ctx: Context, actor: Actor, status: Optional[str] = None) -> list[dict]:
    if actor.role == V:
        rows = ctx.store.query("reservations", "volunteer_id", actor.user_id)
    else:
        rows = [r for r in ctx.store.scan("reservations") if _visible_logistics(actor, r)]
    rows = [{k: v for k, v in r.items() if k != "idempotency_key"} for r in rows if not status or r["status"] == status]
    return sorted(rows, key=lambda r: (r["created_at"], r["id"]), reverse=True)


def place_view(actor: Actor, place: dict, kind: str) -> dict:
    """Full record for admins and the place's own manager; location-only for everyone else (no contact details)."""
    own = actor.role == A or (kind == "centre" and actor.role == CM and actor.centre_id == place["id"]) \
        or (kind == "shelter" and actor.role == SM and actor.shelter_id == place["id"])
    return place if own else {k: place[k] for k in _PUBLIC_PLACE}


def delivery_detail(ctx: Context, actor: Actor, delivery_id: str) -> dict:
    """Delivery plus pickup/drop-off details. Contacts are shared only with the people doing the handover."""
    d = get_delivery(ctx, actor, delivery_id)
    centre, shelter = ctx.store.get("centres", d["centre_id"]), ctx.store.get("shelters", d["shelter_id"])
    return {**d, "centre": centre and {k: centre[k] for k in (*_PUBLIC_PLACE, "contact_name", "contact_phone")},
            "shelter": shelter and {k: shelter[k] for k in (*_PUBLIC_PLACE, "contact_name", "contact_phone")}}


def opportunities_view(ctx: Context, matches: list[Match]) -> list[dict]:
    """Match + the minimum a volunteer needs to decide (place names/locations, item facts). No contact details yet."""
    donations = {d["id"]: d for d in ctx.store.scan("donations")}
    centres = {c["id"]: c for c in ctx.store.scan("centres")}
    shelters = {s["id"]: s for s in ctx.store.scan("shelters")}
    out = []
    for m in matches:
        d, c, s = donations[m.donation_id], centres[m.centre_id], shelters[m.shelter_id]
        out.append({**m.to_dict(), "factors": [dict(f) if isinstance(f, dict) else f for f in m.to_dict()["factors"]],
                    "item": {"category": d["category"], "size": d.get("size"), "condition": d["condition"]},
                    "centre": {k: c[k] for k in _PUBLIC_PLACE}, "shelter": {k: s[k] for k in _PUBLIC_PLACE}})
    return out
