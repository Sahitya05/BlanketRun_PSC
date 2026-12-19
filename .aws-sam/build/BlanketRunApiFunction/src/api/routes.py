"""HTTP routes. Handlers only parse/shape I/O; permissions are enforced here (roles=) AND again inside the services."""
import re

from ..auth.roles import from_api, to_api
from ..models.enums import Role
from ..services import analytics, audit, deliveries as dlv, inventory, matching, notifications, queries, registry, reservations as rsv, uploads
from ..services import shelter_requests as reqs
from ..utils.errors import BadRequest, Conflict, NotFound, ValidationError
from ..utils.validation import text
from .app import router as R
from .framework import Request

A, CM, SM, V = Role.ADMIN.value, Role.CENTRE_MANAGER.value, Role.SHELTER_MANAGER.value, Role.VOLUNTEER.value
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,24}$")
PLACE_FIELDS = {"name", "address", "city", "lat", "lng", "contact_name", "contact_phone", "capacity"}


def user_view(u: dict) -> dict:
    return {**u, "role": to_api(u["role"])}


def _list(req: Request, rows: list) -> dict:
    return req.page(rows)


# ------------------------------------------------------------------ health & auth
@R.add("GET", "/health", public=True)
def health(req): return {"status": "ok"}


def _email(v) -> str:
    v = text(v, "email", max_len=254).lower()
    if not EMAIL.match(v):
        raise ValidationError("Enter a valid email address", field="email")
    return v


def _idp(req):
    if not req.deps.idp:
        raise NotFound("Resource not found")
    return req.deps.idp


@R.add("POST", "/auth/register", public=True, fields={"email", "password", "name"})
def register(req):
    pw = req.body.get("password")
    if not isinstance(pw, str) or not 8 <= len(pw) <= 128:
        raise ValidationError("Password must be 8 to 128 characters", field="password")
    _idp(req).sign_up(_email(req.body.get("email")), pw, text(req.body.get("name"), "name", max_len=80))
    return 202, {"message": "If this address can be registered, a confirmation code has been sent to it."}


@R.add("POST", "/auth/confirm", public=True, fields={"email", "code"})
def confirm(req):
    code = text(req.body.get("code"), "code", max_len=12)
    email = _email(req.body.get("email"))
    _idp(req).confirm(email, code)
    notifications.notify_account_confirmed(req.ctx, email=email)
    return {"message": "Email confirmed. You can now sign in."}


@R.add("POST", "/auth/resend-confirmation", public=True, fields={"email"})
def resend_confirmation(req):
    _idp(req).resend_confirmation(_email(req.body.get("email")))
    return 202, {"message": "If this account can be confirmed, a new confirmation code has been sent."}


@R.add("POST", "/auth/forgot-password", public=True, fields={"email"})
def forgot_password(req):
    _idp(req).forgot_password(_email(req.body.get("email")))
    return 202, {"message": "If an account exists for this email, a password reset code has been sent."}


@R.add("POST", "/auth/reset-password", public=True, fields={"email", "code", "new_password"})
def reset_password(req):
    code = text(req.body.get("code"), "code", max_len=12)
    pw = req.body.get("new_password")
    if not isinstance(pw, str) or not 8 <= len(pw) <= 128:
        raise ValidationError("Password must be 8 to 128 characters", field="new_password")
    _idp(req).confirm_forgot_password(_email(req.body.get("email")), code, pw)
    return {"message": "Password has been reset. You can now sign in."}


@R.add("POST", "/auth/login", public=True, fields={"email", "password"})
def login(req):
    pw = req.body.get("password")
    if not isinstance(pw, str) or not 1 <= len(pw) <= 128:
        raise ValidationError("Password is required", field="password")
    return _idp(req).login(_email(req.body.get("email")), pw)


@R.add("POST", "/auth/refresh", public=True, fields={"refresh_token"})
def refresh(req): return _idp(req).refresh(text(req.body.get("refresh_token"), "refresh_token", max_len=4096))


@R.add("POST", "/auth/logout")
def logout(req):
    if req.deps.idp:
        req.deps.idp.sign_out(req.token)
    return {"message": "Signed out"}


@R.add("GET", "/auth/demo-users", public=True, demo_only=True)
def demo_users(req):
    return {"warning": "Development demo mode. Not available in production.",
            "users": [{"id": u["id"], "name": u["name"], "role": to_api(u["role"])} for u in sorted(req.ctx.store.scan("users"), key=lambda u: (u["role"], u["id"])) if u.get("is_seed")]}


@R.add("POST", "/auth/demo-login", public=True, demo_only=True, fields={"user_id"})
def demo_login(req):
    u = req.ctx.store.get("users", text(req.body.get("user_id"), "user_id", max_len=64))
    if not u or not u.get("is_seed") or not u.get("active", True):
        raise NotFound("Demo user not found")
    token, ttl = req.deps.demo.issue(u["id"])
    return {"access_token": token, "expires_in": ttl, "token_type": "Bearer", "user": user_view(u)}


@R.add("GET", "/me")
def me(req): return user_view(req.ctx.store.get("users", req.actor.user_id))


@R.add("PUT", "/me", fields={"name"})
def update_me(req): return user_view(registry.update_profile(req.ctx, req.actor, req.body.get("name")))


# ------------------------------------------------------------------ users (admin)
@R.add("GET", "/users", roles={A})
def list_users(req):
    role = req.q("role")
    return _list(req, [user_view(u) for u in registry.list_users(req.ctx, req.actor, from_api(role) if role else None)])


@R.add("POST", "/users", roles={A}, fields={"id", "name", "email", "role", "centre_id", "shelter_id"})
def create_user(req):
    d = {**req.body, "role": from_api(req.body.get("role"))}
    if not isinstance(d.get("id"), str) or not re.fullmatch(r"[A-Za-z0-9_\-]{3,64}", d["id"]):
        raise ValidationError("id must be the Cognito user id (3-64 letters, digits, - or _)", field="id")
    if req.ctx.store.get("users", d["id"]):
        raise Conflict("A profile for this user already exists")
    return 201, user_view(registry.create_user(req.ctx, req.actor, d))


def _not_self(req):
    if req.params["id"] == req.actor.user_id:
        raise Conflict("You cannot change your own role or status")


@R.add("PUT", "/users/{id}/role", roles={A}, fields={"role", "centre_id", "shelter_id"})
def set_role(req):
    _not_self(req)
    b = req.body
    return user_view(registry.set_user_role(req.ctx, req.actor, req.params["id"], from_api(b.get("role")), b.get("centre_id"), b.get("shelter_id")))


@R.add("PUT", "/users/{id}/active", roles={A}, fields={"active"})
def set_active(req):
    _not_self(req)
    return user_view(registry.set_user_active(req.ctx, req.actor, req.params["id"], req.body.get("active")))


# ------------------------------------------------------------------ centres & shelters
def _places(kind, table, lister):
    @R.add("GET", f"/{table}")
    def list_(req): return _list(req, [queries.place_view(req.actor, p, kind) for p in lister(req.ctx)])

    @R.add("GET", f"/{table}/{{id}}")
    def get_(req):
        p = req.ctx.store.get(table, req.params["id"])
        if not p:
            raise NotFound(f"{kind.capitalize()} not found")
        return queries.place_view(req.actor, p, kind)
    return list_, get_


_places("centre", "centres", registry.list_centres)
_places("shelter", "shelters", registry.list_shelters)


@R.add("POST", "/centres", roles={A}, fields=PLACE_FIELDS)
def create_centre(req): return 201, registry.create_centre(req.ctx, req.actor, req.body)


@R.add("POST", "/shelters", roles={A}, fields=PLACE_FIELDS)
def create_shelter(req): return 201, registry.create_shelter(req.ctx, req.actor, req.body)


@R.add("PUT", "/shelters/{id}", roles={A, SM}, fields=PLACE_FIELDS)
def update_shelter(req):
    if not req.ctx.store.get("shelters", req.params["id"]):
        raise NotFound("Shelter not found")
    return registry.update_shelter(req.ctx, req.actor, req.params["id"], req.body)


# ------------------------------------------------------------------ donations
@R.add("GET", "/donations", roles={A, CM})
def list_donations(req): return _list(req, inventory.list_donations(req.ctx, req.actor, req.q("centre_id")))


@R.add("POST", "/donations", roles={A, CM}, fields={"centre_id", "category", "quantity", "condition", "size", "description", "image_keys"})
def create_donation(req):
    d = {**req.body}
    if req.actor.role == CM:
        d.setdefault("centre_id", req.actor.centre_id)
    return 201, inventory.register_donation(req.ctx, req.actor, d)


@R.add("GET", "/donations/{id}", roles={A, CM})
def get_donation(req): return queries.get_donation(req.ctx, req.actor, req.params["id"])


@R.add("POST", "/donations/{id}/stock", roles={A, CM}, fields={"delta", "reason"})
def adjust_stock(req):
    queries.get_donation(req.ctx, req.actor, req.params["id"])  # 404 for other centres' stock
    return inventory.adjust_stock(req.ctx, req.actor, req.params["id"], req.body.get("delta"), req.body.get("reason"))


@R.add("POST", "/donations/{id}/inspection", roles={A, CM}, fields={"outcome"})
def inspect(req):
    queries.get_donation(req.ctx, req.actor, req.params["id"])
    return inventory.inspect_donation(req.ctx, req.actor, req.params["id"], req.body.get("outcome"))


# ------------------------------------------------------------------ donation image uploads
@R.add("POST", "/uploads/presign", roles={A, CM}, fields={"centre_id", "filename", "content_type", "size_bytes"})
def presign_upload(req):
    return uploads.request_upload_url(req.ctx, req.actor, req.body)


@R.add("POST", "/uploads/{id}/verify", roles={A, CM})
def verify_upload(req):
    return uploads.verify_upload(req.ctx, req.actor, req.params["id"])


@R.add("GET", "/donations/{id}/images", roles={A, CM})
def list_donation_images(req):
    return {"items": uploads.list_donation_images(req.ctx, req.actor, req.params["id"])}


@R.add("POST", "/donations/{id}/images", roles={A, CM}, fields={"image_keys"})
def attach_donation_images(req):
    return uploads.attach_images_to_donation(req.ctx, req.actor, req.params["id"], req.body.get("image_keys"))


@R.add("DELETE", "/donations/{id}/images/{image_id}", roles={A, CM})
def delete_donation_image(req):
    return uploads.delete_donation_image(req.ctx, req.actor, req.params["id"], req.params["image_id"])


@R.add("PUT", "/uploads/local/{id}", public=True)
def local_upload_put(req):
    return uploads.handle_local_upload(
        req.ctx,
        req.params["id"],
        req.query,
        req.body.get("_raw"),
        bool(req.body.get("_b64")),
        str(req.body.get("_ctype", "")),
    )


@R.add("GET", "/uploads/local/{id}", public=True)
def local_upload_get(req):
    return uploads.handle_local_download(req.ctx, req.params["id"], req.query)


# ------------------------------------------------------------------ shelter requests
@R.add("GET", "/requests", roles={A, SM, CM, V})
def list_requests(req): return _list(req, reqs.list_requests(req.ctx, req.actor, req.q("shelter_id"), req.q("status")))


@R.add("POST", "/requests", roles={A, SM}, fields={"shelter_id", "category", "quantity", "urgency", "size", "notes"})
def create_request(req):
    d = {**req.body}
    if req.actor.role == SM:
        d.setdefault("shelter_id", req.actor.shelter_id)
    return 201, reqs.create_request(req.ctx, req.actor, d)


@R.add("GET", "/requests/{id}", roles={A, SM, CM, V})
def get_request(req): return queries.get_request(req.ctx, req.actor, req.params["id"])


@R.add("PUT", "/requests/{id}", roles={A, SM}, fields={"urgency", "notes", "quantity"})
def update_request(req):
    queries.get_request(req.ctx, req.actor, req.params["id"])
    return reqs.update_request(req.ctx, req.actor, req.params["id"], req.body)


def _request_action(name, fn, roles):
    @R.add("POST", f"/requests/{{id}}/{name}", roles=roles)
    def handler(req):
        queries.get_request(req.ctx, req.actor, req.params["id"])
        return fn(req.ctx, req.actor, req.params["id"])


_request_action("cancel", reqs.cancel_request, {A, SM})
_request_action("approve", reqs.approve_request, {A})
_request_action("reject", reqs.reject_request, {A})


# ------------------------------------------------------------------ matching
@R.add("GET", "/matching/requests/{id}", roles={A, SM})
def match_request(req):
    queries.get_request(req.ctx, req.actor, req.params["id"])
    return _list(req, queries.opportunities_view(req.ctx, matching.matches_for_request(req.ctx, req.params["id"], limit=100)))


@R.add("GET", "/matching/donations/{id}", roles={A, CM})
def match_donation(req):
    queries.get_donation(req.ctx, req.actor, req.params["id"])
    return _list(req, queries.opportunities_view(req.ctx, matching.matches_for_donation(req.ctx, req.params["id"], limit=100)))


@R.add("GET", "/opportunities", roles={V, A})
def opportunities(req): return _list(req, queries.opportunities_view(req.ctx, matching.pickup_opportunities(req.ctx, limit=500)))


# ------------------------------------------------------------------ reservations (volunteer claims)
@R.add("POST", "/reservations", roles={V}, fields={"donation_id", "request_id", "qty", "idempotency_key"})
def claim(req):
    key = req.headers.get("idempotency-key") or req.body.get("idempotency_key")
    if not key:
        raise BadRequest("An Idempotency-Key header is required so retries cannot double-claim")
    out = rsv.claim(req.ctx, req.actor, donation_id=req.body.get("donation_id"), request_id=req.body.get("request_id"),
                    qty=req.body.get("qty"), idempotency_key=key)
    out["reservation"] = {k: v for k, v in out["reservation"].items() if k != "idempotency_key"}
    return (200 if out["replayed"] else 201), out


@R.add("GET", "/reservations", roles={V, A, CM, SM})
def list_reservations(req): return _list(req, queries.list_reservations(req.ctx, req.actor, req.q("status")))


@R.add("GET", "/reservations/{id}", roles={V, A, CM, SM})
def get_reservation(req): return queries.get_reservation(req.ctx, req.actor, req.params["id"])


@R.add("POST", "/reservations/{id}/cancel", roles={V, A}, fields={"reason"})
def cancel(req):
    queries.get_reservation(req.ctx, req.actor, req.params["id"])
    out = rsv.cancel(req.ctx, req.actor, req.params["id"], req.body.get("reason") or "cancelled by user")
    return {k: v for k, v in out.items() if k != "idempotency_key"}


# ------------------------------------------------------------------ deliveries
@R.add("GET", "/deliveries")
def list_deliveries(req): return _list(req, dlv.list_deliveries(req.ctx, req.actor, req.q("status")))


@R.add("GET", "/deliveries/{id}")
def get_delivery(req): return queries.delivery_detail(req.ctx, req.actor, req.params["id"])


def _delivery_action(name, fn):
    @R.add("POST", f"/deliveries/{{id}}/{name}", roles={V, A})
    def handler(req):
        queries.get_delivery(req.ctx, req.actor, req.params["id"])   # not yours => 404, before any state check
        return fn(req.ctx, req.actor, req.params["id"])


_delivery_action("pickup", dlv.confirm_pickup)
_delivery_action("transit", dlv.start_transit)
_delivery_action("deliver", dlv.confirm_delivery)


@R.add("POST", "/deliveries/{id}/receipt", roles={SM, A}, fields={"received_qty", "note"})
def receipt(req):
    queries.get_delivery(req.ctx, req.actor, req.params["id"])
    return dlv.confirm_receipt(req.ctx, req.actor, req.params["id"], req.body.get("received_qty"), req.body.get("note"))


# ------------------------------------------------------------------ admin
@R.add("GET", "/admin/analytics", roles={A})
def analytics_(req): return analytics.summary(req.ctx, req.actor, req.q("source", default="all"))


@R.add("GET", "/admin/audit-logs", roles={A})
def audit_logs(req): return _list(req, audit.list_logs(req.ctx, req.actor, req.q("entity_type"), req.q("entity_id"), limit=1000))


@R.add("POST", "/admin/expire-reservations", roles={A})
def expire(req): return {"expired": rsv.expire_due(req.ctx)}


# ------------------------------------------------------------------ notifications
@R.add("GET", "/notifications")
def list_notifications(req):
    unread = req.q("unread_only", allowed={"true", "false"}) == "true"
    rows, unread_count = notifications.list_my_notifications(req.ctx, req.actor, unread_only=unread)
    page = _list(req, rows)
    page["unread_count"] = unread_count
    return page


@R.add("GET", "/notifications/preferences")
def get_notification_preferences(req):
    return notifications.get_preferences(req.ctx, req.actor)


@R.add("PUT", "/notifications/preferences", fields={"in_app", "email", "sms", "phone", "events"})
def update_notification_preferences(req):
    return notifications.update_preferences(req.ctx, req.actor, req.body)


@R.add("POST", "/notifications/read-all")
def mark_all_notifications_read(req):
    return {"updated": notifications.mark_all_read(req.ctx, req.actor)}


@R.add("GET", "/notifications/{id}")
def get_notification(req):
    return notifications.get_my_notification(req.ctx, req.actor, req.params["id"])


@R.add("POST", "/notifications/{id}/read")
def mark_notification_read(req):
    return notifications.mark_read(req.ctx, req.actor, req.params["id"])
