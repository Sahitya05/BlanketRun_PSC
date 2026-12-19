"""Collection centres, shelters and user profiles (Cognito owns credentials; we store profiles/roles)."""
from typing import Optional

from ..models.entities import Place, User
from ..models.enums import Role
from ..utils.errors import NotFound, ValidationError
from ..utils.ids import new_id
from ..utils.validation import choice, coords, positive_int, text
from . import audit, notifications
from .context import Actor, Context
from .permissions import require_role, require_shelter_access
from ..repositories.base import Put, Update


def _place(ctx: Context, actor: Actor, data: dict, prefix: str) -> Place:
    lat, lng = coords(data.get("lat"), data.get("lng"))
    cap = data.get("capacity")
    return Place(
        id=new_id(prefix), name=text(data.get("name"), "name"), address=text(data.get("address"), "address"),
        city=text(data.get("city"), "city", max_len=80), lat=lat, lng=lng,
        contact_name=text(data.get("contact_name"), "contact_name", max_len=80),
        contact_phone=text(data.get("contact_phone"), "contact_phone", max_len=30),
        capacity=positive_int(cap, "capacity") if cap is not None else None,
        created_at=ctx.now_iso(), is_seed=bool(data.get("is_seed", False)),
    )


def create_centre(ctx: Context, actor: Actor, data: dict) -> dict:
    require_role(actor, Role.ADMIN)
    c = _place(ctx, actor, data, "ctr")
    ctx.store.transact([Put("centres", c.to_item()), audit.entry(ctx, actor.user_id, "centre", c.id, "created", name=c.name)])
    return c.to_item()


def create_shelter(ctx: Context, actor: Actor, data: dict) -> dict:
    require_role(actor, Role.ADMIN)
    s = _place(ctx, actor, data, "shl")
    ctx.store.transact([Put("shelters", s.to_item()), audit.entry(ctx, actor.user_id, "shelter", s.id, "created", name=s.name)])
    return s.to_item()


def update_shelter(ctx: Context, actor: Actor, shelter_id: str, data: dict) -> dict:
    require_role(actor, Role.ADMIN, Role.SHELTER_MANAGER)
    require_shelter_access(actor, shelter_id)
    cur = ctx.store.get("shelters", shelter_id)
    if not cur:
        raise NotFound("Shelter not found")
    merged = {**cur, **{k: v for k, v in data.items() if k in {"name", "address", "city", "lat", "lng", "contact_name", "contact_phone", "capacity"}}}
    p = _place(ctx, actor, merged, "shl")
    changes = {k: v for k, v in p.to_item().items() if k not in {"id", "created_at", "is_seed"}}
    ctx.store.transact([Update("shelters", shelter_id, set=changes), audit.entry(ctx, actor.user_id, "shelter", shelter_id, "updated", fields=sorted(changes))])
    return ctx.store.get("shelters", shelter_id)


def create_user(ctx: Context, actor: Actor, data: dict) -> dict:
    require_role(actor, Role.ADMIN)
    role = choice(data.get("role"), Role, "role")
    centre_id, shelter_id = data.get("centre_id"), data.get("shelter_id")
    if role == Role.CENTRE_MANAGER.value and not (centre_id and ctx.store.get("centres", centre_id)):
        raise ValidationError("centre_manager requires a valid centre_id", field="centre_id")
    if role == Role.SHELTER_MANAGER.value and not (shelter_id and ctx.store.get("shelters", shelter_id)):
        raise ValidationError("shelter_manager requires a valid shelter_id", field="shelter_id")
    u = User(
        id=data.get("id") or new_id("usr"), name=text(data.get("name"), "name", max_len=80),
        email=text(data.get("email"), "email", max_len=120).lower(), role=role,
        centre_id=centre_id if role == Role.CENTRE_MANAGER.value else None,
        shelter_id=shelter_id if role == Role.SHELTER_MANAGER.value else None,
        created_at=ctx.now_iso(), is_seed=bool(data.get("is_seed", False)),
    )
    ctx.store.transact([Put("users", u.to_item()), audit.entry(ctx, actor.user_id, "user", u.id, "created", role=role)])
    return u.to_item()


def set_user_role(ctx: Context, actor: Actor, user_id: str, role: str, centre_id: Optional[str] = None, shelter_id: Optional[str] = None) -> dict:
    require_role(actor, Role.ADMIN)
    role = choice(role, Role, "role")
    if not ctx.store.get("users", user_id):
        raise NotFound("User not found")
    if role == Role.CENTRE_MANAGER.value and not (isinstance(centre_id, str) and ctx.store.get("centres", centre_id)):
        raise ValidationError("centre_manager requires a valid centre_id", field="centre_id")
    if role == Role.SHELTER_MANAGER.value and not (isinstance(shelter_id, str) and ctx.store.get("shelters", shelter_id)):
        raise ValidationError("shelter_manager requires a valid shelter_id", field="shelter_id")
    ctx.store.transact([
        Update("users", user_id, set={"role": role, "centre_id": centre_id if role == Role.CENTRE_MANAGER.value else None,
                                      "shelter_id": shelter_id if role == Role.SHELTER_MANAGER.value else None}),
        audit.entry(ctx, actor.user_id, "user", user_id, "role_changed", role=role),
    ])
    return ctx.store.get("users", user_id)


def list_centres(ctx: Context) -> list[dict]:
    return sorted(ctx.store.scan("centres"), key=lambda r: r["name"])


def list_shelters(ctx: Context) -> list[dict]:
    return sorted(ctx.store.scan("shelters"), key=lambda r: r["name"])


def list_users(ctx: Context, actor: Actor, role: Optional[str] = None) -> list[dict]:
    require_role(actor, Role.ADMIN)
    rows = ctx.store.query("users", "role", role) if role else ctx.store.scan("users")
    return sorted(rows, key=lambda r: r["name"])


def provision_volunteer(ctx: Context, user_id: str, email: str, name: str) -> dict:
    """First verified login of a self-registered user: role is decided HERE (always volunteer), never by the client."""
    u = User(id=user_id, name=name[:80] or "New volunteer", email=(email or "")[:120].lower(), role=Role.VOLUNTEER.value, created_at=ctx.now_iso())
    try:
        ctx.store.transact([Put("users", u.to_item()), audit.entry(ctx, user_id, "user", user_id, "self_registered")])
    except Exception:  # lost a race with a parallel first request: use the record that won
        existing = ctx.store.get("users", user_id)
        if not existing:
            raise
        return existing
    item = u.to_item()
    notifications.notify_account_confirmed(ctx, user_id=user_id)
    return item


def update_profile(ctx: Context, actor: Actor, name) -> dict:
    ctx.store.transact([Update("users", actor.user_id, set={"name": text(name, "name", max_len=80)}),
                        audit.entry(ctx, actor.user_id, "user", actor.user_id, "profile_updated")])
    return ctx.store.get("users", actor.user_id)


def set_user_active(ctx: Context, actor: Actor, user_id: str, active: bool) -> dict:
    require_role(actor, Role.ADMIN)
    if not isinstance(active, bool):
        raise ValidationError("active must be true or false", field="active")
    if not ctx.store.get("users", user_id):
        raise NotFound("User not found")
    ctx.store.transact([Update("users", user_id, set={"active": active}),
                        audit.entry(ctx, actor.user_id, "user", user_id, "activated" if active else "deactivated")])
    return ctx.store.get("users", user_id)
