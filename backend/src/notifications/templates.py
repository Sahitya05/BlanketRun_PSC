"""Notification message templates for all 12 BlanketRun lifecycle events."""
import re
from dataclasses import dataclass

from ..models.enums import NotificationEvent as E

_SENSITIVE_KEYS = {
    "access_token",
    "refresh_token",
    "id_token",
    "password",
    "secret",
    "authorization",
    "idempotency_key",
    "token",
    "email",
    "phone",
    "contact_phone",
}
_JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")


@dataclass(frozen=True)
class RenderedNotification:
    title: str
    email_subject: str
    message: str
    sms_text: str


def sanitize_text(value: str) -> str:
    return _JWT_RE.sub("[REDACTED]", str(value or ""))


def sanitize_metadata(data: dict) -> dict:
    clean = {}
    for k, v in (data or {}).items():
        if str(k).lower() in _SENSITIVE_KEYS:
            continue
        if isinstance(v, (str, int, float, bool)) or v is None:
            clean[k] = sanitize_text(v) if isinstance(v, str) else v
    return clean


def _cat(v: str) -> str:
    return (v or "items").replace("_", " ")


def render_notification(event_type: str, ctx_data: dict) -> RenderedNotification:
    d = sanitize_metadata(ctx_data)
    cat = _cat(str(d.get("category", "items")))
    qty = d.get("qty") or d.get("quantity") or ""
    shelter = d.get("shelter_name") or d.get("shelter_id") or "shelter"
    centre = d.get("centre_name") or d.get("centre_id") or "collection centre"
    urgency = str(d.get("urgency", "")).upper()

    if event_type == E.NEW_SHELTER_REQUEST.value:
        title = f"New {urgency or 'shelter'} request for {cat}".strip()
        msg = f"{shelter} requested {qty} {cat} (urgency: {d.get('urgency', 'normal')})."
        sms = f"BlanketRun: {shelter} needs {qty} {cat} ({d.get('urgency', 'normal')})."
    elif event_type == E.NEW_DONATION.value:
        title = f"New donation registered: {qty} {cat}"
        msg = f"{centre} registered {qty} {cat} ({d.get('condition', 'good')})."
        sms = f"BlanketRun: {centre} logged {qty} {cat}."
    elif event_type == E.MATCHING_DONATION_FOUND.value:
        score = d.get("score")
        score_txt = f" (match score {score}/100)" if score is not None else ""
        title = f"Matching {cat} found for {shelter}"
        msg = f"{centre} has {qty} {cat} matching {shelter}{score_txt}."
        sms = f"BlanketRun match: {qty} {cat} at {centre} for {shelter}."
    elif event_type == E.RESERVATION_CLAIMED.value:
        title = f"Reservation claimed for {qty} {cat}"
        msg = f"A volunteer claimed {qty} {cat} from {centre} for {shelter} (expires {d.get('expires_at', 'soon')})."
        sms = f"BlanketRun: {qty} {cat} claimed for {shelter} from {centre}."
    elif event_type == E.RESERVATION_CANCELLED.value:
        title = f"Reservation cancelled ({qty} {cat})"
        msg = f"Claim for {qty} {cat} ({centre} -> {shelter}) was cancelled; stock returned to inventory."
        sms = f"BlanketRun: Reservation cancelled for {qty} {cat}; stock released."
    elif event_type == E.RESERVATION_EXPIRED.value:
        title = f"Reservation expired ({qty} {cat})"
        msg = f"Uncollected reservation for {qty} {cat} ({centre} -> {shelter}) expired and stock was released."
        sms = f"BlanketRun: Reservation expired for {qty} {cat}; stock released."
    elif event_type == E.PICKUP_CONFIRMED.value:
        title = f"Pickup confirmed for {qty} {cat}"
        msg = f"Volunteer confirmed pickup of {qty} {cat} from {centre} bound for {shelter}."
        sms = f"BlanketRun: Pickup confirmed for {qty} {cat} to {shelter}."
    elif event_type == E.DELIVERY_IN_TRANSIT.value:
        title = f"Delivery in transit to {shelter}"
        msg = f"Volunteer is in transit with {qty} {cat} from {centre} to {shelter}."
        sms = f"BlanketRun: {qty} {cat} is now in transit to {shelter}."
    elif event_type == E.DELIVERY_COMPLETED.value:
        title = f"Delivery completed at {shelter}"
        msg = f"Volunteer marked {qty} {cat} as delivered at {shelter}. Please confirm receipt."
        sms = f"BlanketRun: {qty} {cat} delivered to {shelter}. Confirm receipt in app."
    elif event_type == E.RECEIPT_CONFIRMED.value:
        title = f"Receipt confirmed by {shelter}"
        msg = f"{shelter} confirmed receipt of {d.get('received_qty', qty)} of {qty} {cat}."
        sms = f"BlanketRun: {shelter} confirmed receipt of {d.get('received_qty', qty)} {cat}."
    elif event_type == E.DELIVERY_DISCREPANCY.value:
        title = f"Delivery discrepancy reported by {shelter}"
        msg = f"{shelter} reported {d.get('received_qty', 0)} received of {qty} {cat}. Note: {d.get('note') or 'none'}."
        sms = f"BlanketRun ALERT: Discrepancy at {shelter} ({d.get('received_qty', 0)}/{qty} {cat})."
    elif event_type == E.ACCOUNT_CONFIRMED.value:
        title = "Account email confirmed"
        msg = "Your BlanketRun account email is confirmed. You are ready to coordinate winter relief deliveries."
        sms = "BlanketRun: Your account email has been confirmed."
    else:
        title = "BlanketRun notification"
        msg = "You have a new update in BlanketRun."
        sms = "BlanketRun: You have a new update."

    return RenderedNotification(
        title=sanitize_text(title)[:140],
        email_subject=f"[BlanketRun] {sanitize_text(title)[:120]}",
        message=sanitize_text(msg)[:500],
        sms_text=sanitize_text(sms)[:160],
    )
