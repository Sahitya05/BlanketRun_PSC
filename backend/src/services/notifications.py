"""Notification orchestration, preferences, idempotent delivery, and domain event helpers.
Core logic is independent of AWS SDKs; AWS SES/SNS adapters are wired only when NOTIFICATION_PROVIDER=aws."""
import hashlib
import logging
import re
from typing import Optional

from ..config import Config
from ..models.entities import Notification
from ..models.enums import NotificationEvent as E, Role
from ..notifications.providers import LocalOutboxProvider, RetryDispatcher
from ..notifications.templates import render_notification, sanitize_metadata
from ..repositories.base import Update
from ..repositories.notifications import NotificationRepository
from ..utils.errors import ValidationError
from ..utils.validation import text
from . import audit
from .context import Actor, Context

log = logging.getLogger("blanketrun.notifications")

MANDATORY_EVENTS = frozenset({E.ACCOUNT_CONFIRMED.value})
ALL_EVENT_NAMES = tuple(e.value for e in E)
DEFAULT_EVENTS = {name: True for name in ALL_EVENT_NAMES}
_PHONE_RE = re.compile(r"^\+?[0-9][0-9\s\-()]{6,19}$")


def build_notifier(cfg: Config) -> RetryDispatcher:
    if cfg.notification_provider == "aws":
        from ..notifications.aws_adapters import SesEmailProvider, SnsSmsProvider
        email_p = SesEmailProvider(cfg.aws_region, cfg.ses_sender_email) if cfg.ses_sender_email else None
        sms_p = SnsSmsProvider(cfg.aws_region, cfg.sns_topic_arn)
        return RetryDispatcher(email_provider=email_p, sms_provider=sms_p, max_retries=cfg.notification_max_retries)
    outbox = LocalOutboxProvider()
    return RetryDispatcher(email_provider=outbox, sms_provider=outbox, max_retries=cfg.notification_max_retries)


def _get_notifier(ctx: Context) -> RetryDispatcher:
    if isinstance(ctx.notifier, RetryDispatcher):
        return ctx.notifier
    if ctx.notifier is None:
        ctx.notifier = build_notifier(ctx.config)
    return ctx.notifier


def _merge_preferences(user: dict) -> dict:
    raw = user.get("notification_preferences") or {}
    raw_events = raw.get("events") if isinstance(raw.get("events"), dict) else {}
    events = {name: bool(raw_events.get(name, True)) for name in ALL_EVENT_NAMES}
    for m in MANDATORY_EVENTS:
        events[m] = True
    return {
        "in_app": bool(raw.get("in_app", True)),
        "email": bool(raw.get("email", True)),
        "sms": bool(raw.get("sms", False)),
        "phone": user.get("phone"),
        "events": events,
    }


def get_preferences(ctx: Context, actor: Actor) -> dict:
    user = ctx.store.get("users", actor.user_id) or {}
    return _merge_preferences(user)


def update_preferences(ctx: Context, actor: Actor, data: dict) -> dict:
    user = ctx.store.get("users", actor.user_id) or {}
    current = _merge_preferences(user)

    for key in ("in_app", "email", "sms"):
        if key in data:
            if not isinstance(data[key], bool):
                raise ValidationError(f"{key} must be true or false", field=key)
            current[key] = data[key]

    sets: dict = {}
    if "phone" in data:
        phone = text(data["phone"], "phone", max_len=30, required=False)
        if phone is not None and not _PHONE_RE.match(phone):
            raise ValidationError("Enter a valid phone number (7-20 digits, optional leading +)", field="phone")
        sets["phone"] = phone
        current["phone"] = phone

    if "events" in data:
        ev = data["events"]
        if not isinstance(ev, dict):
            raise ValidationError("events must be an object mapping event names to booleans", field="events")
        unknown = sorted(set(ev) - set(ALL_EVENT_NAMES))
        if unknown:
            raise ValidationError(f"Unknown notification event(s): {', '.join(unknown)}", field="events")
        for k, v in ev.items():
            if not isinstance(v, bool):
                raise ValidationError(f"Preference for '{k}' must be true or false", field="events")
            current["events"][k] = True if k in MANDATORY_EVENTS else v

    stored_prefs = {
        "in_app": current["in_app"],
        "email": current["email"],
        "sms": current["sms"],
        "events": current["events"],
    }
    sets["notification_preferences"] = stored_prefs
    ctx.store.transact([
        Update("users", actor.user_id, set=sets),
        audit.entry(ctx, actor.user_id, "user", actor.user_id, "notification_preferences_updated"),
    ])
    return _merge_preferences(ctx.store.get("users", actor.user_id) or {})


def list_my_notifications(ctx: Context, actor: Actor, unread_only: bool = False) -> tuple[list[dict], int]:
    repo = NotificationRepository(ctx.store)
    return repo.list_for_user(actor.user_id, unread_only=unread_only), repo.unread_count(actor.user_id)


def get_my_notification(ctx: Context, actor: Actor, notification_id: str) -> dict:
    return NotificationRepository(ctx.store).get_for_user(actor.user_id, notification_id)


def mark_read(ctx: Context, actor: Actor, notification_id: str) -> dict:
    return NotificationRepository(ctx.store).mark_read(actor.user_id, notification_id, ctx.now_iso())


def mark_all_read(ctx: Context, actor: Actor) -> int:
    return NotificationRepository(ctx.store).mark_all_read(actor.user_id, ctx.now_iso())


def _deterministic_id(dedupe_key: str, user_id: str) -> str:
    digest = hashlib.sha256(f"{dedupe_key}|{user_id}".encode("utf-8")).hexdigest()[:24]
    return f"ntf_{digest}"


def _active_users_by_role(ctx: Context, role: str, *, centre_id: Optional[str] = None, shelter_id: Optional[str] = None) -> list[str]:
    rows = ctx.store.query("users", "role", role)
    out = []
    for u in rows:
        if not u.get("active", True):
            continue
        if centre_id and u.get("centre_id") != centre_id:
            continue
        if shelter_id and u.get("shelter_id") != shelter_id:
            continue
        out.append(u["id"])
    return out


def emit(
    ctx: Context,
    *,
    event_type: str,
    entity_type: str,
    entity_id: str,
    recipients: list[str],
    data: dict,
    dedupe_key: str,
    is_seed: bool = False,
) -> list[dict]:
    """Create idempotent in-app notifications and dispatch enabled email/SMS channels safely."""
    repo = NotificationRepository(ctx.store)
    notifier = _get_notifier(ctx)
    rendered = render_notification(event_type, data)
    meta = sanitize_metadata(data)
    mandatory = event_type in MANDATORY_EVENTS
    now_iso = ctx.now_iso()

    seen: set[str] = set()
    results: list[dict] = []
    for uid in recipients:
        if not uid or uid in seen:
            continue
        seen.add(uid)
        user = ctx.store.get("users", uid)
        if not user or not user.get("active", True):
            continue

        prefs = _merge_preferences(user)
        if not mandatory and not prefs["events"].get(event_type, True):
            continue

        want_in_app = True if mandatory else prefs["in_app"]
        want_email = True if mandatory else prefs["email"]
        want_sms = False if mandatory else prefs["sms"]
        if not (want_in_app or want_email or want_sms):
            continue

        nid = _deterministic_id(dedupe_key, uid)
        user_email = user.get("email")
        user_phone = user.get("phone")
        will_email = bool(want_email and notifier.email_provider and user_email and not str(user_email).endswith(".invalid"))
        will_sms = bool(want_sms and notifier.sms_provider and user_phone)

        initial_channels = {
            "in_app": {"status": "sent" if want_in_app else "skipped"},
            "email": {"status": "pending" if will_email else "skipped"},
            "sms": {"status": "pending" if will_sms else "skipped"},
        }
        notif = Notification(
            id=nid,
            user_id=uid,
            event_type=event_type,
            title=rendered.title,
            message=rendered.message,
            entity_type=entity_type,
            entity_id=entity_id,
            read=False if want_in_app else True,
            read_at=None if want_in_app else now_iso,
            delivery_status="pending" if (will_email or will_sms) else "sent",
            channels=initial_channels,
            metadata=meta,
            created_at=now_iso,
            is_seed=is_seed,
        )
        rec, created = repo.create_idempotent(notif)
        if not created:
            # Duplicate event: never re-send email or SMS.
            results.append(rec)
            continue

        if not (will_email or will_sms):
            results.append(rec)
            continue

        channels = dict(initial_channels)
        any_failed = False

        if will_email:
            er = notifier.dispatch_email(nid, user_email, rendered.email_subject, rendered.message)
            channels["email"] = {"status": er.status, "attempts": er.attempts}
            if er.message_id:
                channels["email"]["message_id"] = er.message_id
            if er.error:
                channels["email"]["error"] = er.error
                any_failed = True

        if will_sms:
            sr = notifier.dispatch_sms(nid, user_phone, rendered.sms_text)
            channels["sms"] = {"status": sr.status, "attempts": sr.attempts}
            if sr.message_id:
                channels["sms"]["message_id"] = sr.message_id
            if sr.error:
                channels["sms"]["error"] = sr.error
                any_failed = True

        overall = "failed" if any_failed else "sent"
        updated = repo.update_delivery_status(nid, overall, channels)
        results.append(updated or rec)

    return results


# ------------------------------------------------------------------ domain event helpers
def _place_name(ctx: Context, table: str, place_id: str) -> str:
    rec = ctx.store.get(table, place_id)
    return rec["name"] if rec else place_id


def _logistics_recipients(ctx: Context, *, volunteer_id: Optional[str] = None, centre_id: Optional[str] = None, shelter_id: Optional[str] = None, include_admins: bool = True) -> list[str]:
    recips = []
    if volunteer_id:
        recips.append(volunteer_id)
    if centre_id:
        recips.extend(_active_users_by_role(ctx, Role.CENTRE_MANAGER.value, centre_id=centre_id))
    if shelter_id:
        recips.extend(_active_users_by_role(ctx, Role.SHELTER_MANAGER.value, shelter_id=shelter_id))
    if include_admins:
        recips.extend(_active_users_by_role(ctx, Role.ADMIN.value))
    return recips


def notify_matching_for_matches(ctx: Context, matches: list, *, trigger_id: str) -> None:
    if not matches:
        return
    top = matches[0]
    centre_name = _place_name(ctx, "centres", top.centre_id)
    shelter_name = _place_name(ctx, "shelters", top.shelter_id)
    recips = _logistics_recipients(ctx, centre_id=top.centre_id, shelter_id=top.shelter_id, include_admins=False)
    emit(
        ctx,
        event_type=E.MATCHING_DONATION_FOUND.value,
        entity_type="request",
        entity_id=top.request_id,
        recipients=recips,
        data={
            "donation_id": top.donation_id,
            "request_id": top.request_id,
            "centre_id": top.centre_id,
            "shelter_id": top.shelter_id,
            "centre_name": centre_name,
            "shelter_name": shelter_name,
            "category": top.category,
            "qty": top.suggested_qty,
            "score": top.score,
        },
        dedupe_key=f"match:{trigger_id}:{top.donation_id}:{top.request_id}",
        is_seed=bool((ctx.store.get("donations", top.donation_id) or {}).get("is_seed")),
    )


def notify_shelter_request(ctx: Context, req_rec: dict) -> None:
    shelter_name = _place_name(ctx, "shelters", req_rec["shelter_id"])
    recips = _logistics_recipients(ctx, shelter_id=req_rec["shelter_id"], include_admins=True)
    emit(
        ctx,
        event_type=E.NEW_SHELTER_REQUEST.value,
        entity_type="request",
        entity_id=req_rec["id"],
        recipients=recips,
        data={
            "request_id": req_rec["id"],
            "shelter_id": req_rec["shelter_id"],
            "shelter_name": shelter_name,
            "category": req_rec["category"],
            "quantity": req_rec["qty_needed"],
            "urgency": req_rec["urgency"],
        },
        dedupe_key=f"new_request:{req_rec['id']}",
        is_seed=bool(req_rec.get("is_seed")),
    )
    if req_rec.get("status") == "open":
        from . import matching
        notify_matching_for_matches(ctx, matching.matches_for_request(ctx, req_rec["id"], limit=3), trigger_id=req_rec["id"])


def notify_request_approved(ctx: Context, req_rec: dict) -> None:
    from . import matching
    notify_matching_for_matches(ctx, matching.matches_for_request(ctx, req_rec["id"], limit=3), trigger_id=f"approved:{req_rec['id']}")


def notify_donation(ctx: Context, don_rec: dict) -> None:
    centre_name = _place_name(ctx, "centres", don_rec["centre_id"])
    recips = _logistics_recipients(ctx, centre_id=don_rec["centre_id"], include_admins=True)
    emit(
        ctx,
        event_type=E.NEW_DONATION.value,
        entity_type="donation",
        entity_id=don_rec["id"],
        recipients=recips,
        data={
            "donation_id": don_rec["id"],
            "centre_id": don_rec["centre_id"],
            "centre_name": centre_name,
            "category": don_rec["category"],
            "quantity": don_rec["qty_total"],
            "condition": don_rec["condition"],
        },
        dedupe_key=f"new_donation:{don_rec['id']}",
        is_seed=bool(don_rec.get("is_seed")),
    )
    if don_rec.get("distributable") and don_rec.get("qty_available", 0) > 0:
        from . import matching
        notify_matching_for_matches(ctx, matching.matches_for_donation(ctx, don_rec["id"], limit=3), trigger_id=don_rec["id"])


def notify_donation_inspected(ctx: Context, don_rec: dict, outcome: str) -> None:
    if outcome in ("new", "good") and don_rec.get("qty_available", 0) > 0:
        from . import matching
        notify_matching_for_matches(ctx, matching.matches_for_donation(ctx, don_rec["id"], limit=3), trigger_id=f"inspected:{don_rec['id']}")


def notify_reservation_claimed(ctx: Context, res_rec: dict, dlv_rec: dict) -> None:
    recips = _logistics_recipients(
        ctx,
        volunteer_id=res_rec["volunteer_id"],
        centre_id=res_rec["centre_id"],
        shelter_id=res_rec["shelter_id"],
        include_admins=True,
    )
    emit(
        ctx,
        event_type=E.RESERVATION_CLAIMED.value,
        entity_type="reservation",
        entity_id=res_rec["id"],
        recipients=recips,
        data={
            "reservation_id": res_rec["id"],
            "delivery_id": dlv_rec["id"],
            "category": dlv_rec["category"],
            "qty": res_rec["qty"],
            "centre_name": _place_name(ctx, "centres", res_rec["centre_id"]),
            "shelter_name": _place_name(ctx, "shelters", res_rec["shelter_id"]),
            "expires_at": res_rec["expires_at"],
        },
        dedupe_key=f"reservation_claimed:{res_rec['id']}",
        is_seed=bool(res_rec.get("is_seed")),
    )


def notify_reservation_cancelled(ctx: Context, res_rec: dict) -> None:
    dlv = ctx.store.get("deliveries", res_rec["delivery_id"]) or {}
    recips = _logistics_recipients(
        ctx,
        volunteer_id=res_rec["volunteer_id"],
        centre_id=res_rec["centre_id"],
        shelter_id=res_rec["shelter_id"],
        include_admins=True,
    )
    emit(
        ctx,
        event_type=E.RESERVATION_CANCELLED.value,
        entity_type="reservation",
        entity_id=res_rec["id"],
        recipients=recips,
        data={
            "reservation_id": res_rec["id"],
            "category": dlv.get("category", "items"),
            "qty": res_rec["qty"],
            "centre_name": _place_name(ctx, "centres", res_rec["centre_id"]),
            "shelter_name": _place_name(ctx, "shelters", res_rec["shelter_id"]),
        },
        dedupe_key=f"reservation_cancelled:{res_rec['id']}",
        is_seed=bool(res_rec.get("is_seed")),
    )


def notify_reservation_expired(ctx: Context, res_rec: dict) -> None:
    dlv = ctx.store.get("deliveries", res_rec["delivery_id"]) or {}
    recips = _logistics_recipients(
        ctx,
        volunteer_id=res_rec["volunteer_id"],
        centre_id=res_rec["centre_id"],
        shelter_id=res_rec["shelter_id"],
        include_admins=True,
    )
    emit(
        ctx,
        event_type=E.RESERVATION_EXPIRED.value,
        entity_type="reservation",
        entity_id=res_rec["id"],
        recipients=recips,
        data={
            "reservation_id": res_rec["id"],
            "category": dlv.get("category", "items"),
            "qty": res_rec["qty"],
            "centre_name": _place_name(ctx, "centres", res_rec["centre_id"]),
            "shelter_name": _place_name(ctx, "shelters", res_rec["shelter_id"]),
        },
        dedupe_key=f"reservation_expired:{res_rec['id']}",
        is_seed=bool(res_rec.get("is_seed")),
    )


def notify_delivery_stage(ctx: Context, dlv_rec: dict, stage: str) -> None:
    event_map = {
        "pickup_confirmed": E.PICKUP_CONFIRMED.value,
        "in_transit": E.DELIVERY_IN_TRANSIT.value,
        "delivered": E.DELIVERY_COMPLETED.value,
    }
    ev = event_map.get(stage)
    if not ev:
        return
    recips = _logistics_recipients(
        ctx,
        volunteer_id=dlv_rec["volunteer_id"] if stage != "in_transit" else None,
        centre_id=dlv_rec["centre_id"] if stage != "in_transit" else None,
        shelter_id=dlv_rec["shelter_id"],
        include_admins=True,
    )
    emit(
        ctx,
        event_type=ev,
        entity_type="delivery",
        entity_id=dlv_rec["id"],
        recipients=recips,
        data={
            "delivery_id": dlv_rec["id"],
            "category": dlv_rec["category"],
            "qty": dlv_rec["qty"],
            "centre_name": _place_name(ctx, "centres", dlv_rec["centre_id"]),
            "shelter_name": _place_name(ctx, "shelters", dlv_rec["shelter_id"]),
        },
        dedupe_key=f"delivery:{stage}:{dlv_rec['id']}",
        is_seed=bool(dlv_rec.get("is_seed")),
    )


def notify_delivery_receipt(ctx: Context, dlv_rec: dict) -> None:
    is_discrepancy = dlv_rec.get("receipt_status") == "discrepancy"
    ev = E.DELIVERY_DISCREPANCY.value if is_discrepancy else E.RECEIPT_CONFIRMED.value
    recips = _logistics_recipients(
        ctx,
        volunteer_id=dlv_rec["volunteer_id"],
        centre_id=dlv_rec["centre_id"],
        shelter_id=None,
        include_admins=True,
    )
    emit(
        ctx,
        event_type=ev,
        entity_type="delivery",
        entity_id=dlv_rec["id"],
        recipients=recips,
        data={
            "delivery_id": dlv_rec["id"],
            "category": dlv_rec["category"],
            "qty": dlv_rec["qty"],
            "received_qty": dlv_rec.get("received_qty"),
            "note": dlv_rec.get("receipt_note"),
            "shelter_name": _place_name(ctx, "shelters", dlv_rec["shelter_id"]),
        },
        dedupe_key=f"delivery:receipt:{dlv_rec['id']}",
        is_seed=bool(dlv_rec.get("is_seed")),
    )


def notify_account_confirmed(ctx: Context, *, user_id: Optional[str] = None, email: Optional[str] = None) -> None:
    target_id = user_id
    if not target_id and email:
        target_email = email.strip().lower()
        for u in ctx.store.scan("users"):
            if str(u.get("email", "")).lower() == target_email:
                target_id = u["id"]
                break
    if not target_id:
        return
    emit(
        ctx,
        event_type=E.ACCOUNT_CONFIRMED.value,
        entity_type="user",
        entity_id=target_id,
        recipients=[target_id],
        data={"user_id": target_id},
        dedupe_key=f"account_confirmed:{target_id}",
        is_seed=False,
    )
