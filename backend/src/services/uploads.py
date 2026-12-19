"""Secure donation image upload & download service (presigned S3 + local signed fallback)."""
import base64
from typing import Optional

from ..config import Config
from ..models.entities import ImageMetadata
from ..models.enums import ImageStatus, Role
from ..repositories.base import Put, TransactionFailed, Update
from ..storage.image_validation import ALLOWED_MIME_TYPES, validate_image_bytes, validate_upload_request
from ..storage.providers import LocalStorageProvider, StorageProvider
from ..utils.errors import BadRequest, Conflict, Forbidden, NotFound, PayloadTooLarge, ValidationError
from ..utils.ids import new_id
from . import audit, queries
from .context import Actor, Context
from .permissions import require_centre_access, require_role

MAX_IMAGES_PER_DONATION = 5


def build_storage(cfg: Config) -> StorageProvider:
    if cfg.storage_backend == "s3":
        if not cfg.upload_bucket:
            raise ValueError("UPLOAD_BUCKET must be configured when STORAGE_BACKEND=s3")
        from ..storage.s3_adapter import S3StorageProvider
        return S3StorageProvider(cfg.upload_bucket, cfg.aws_region)
    return LocalStorageProvider(cfg.local_upload_dir, base_url=cfg.local_upload_base_url)


def _get_storage(ctx: Context) -> StorageProvider:
    if ctx.storage is None:
        ctx.storage = build_storage(ctx.config)
    return ctx.storage  # type: ignore[return-value]


def _owned_image(ctx: Context, actor: Actor, image_id: str) -> dict:
    require_role(actor, Role.ADMIN, Role.CENTRE_MANAGER)
    img = ctx.store.get("images", image_id)
    if not img or not (actor.role == Role.ADMIN.value or actor.centre_id == img["centre_id"]):
        raise NotFound("Image not found")
    return img


def request_upload_url(ctx: Context, actor: Actor, data: dict) -> dict:
    require_role(actor, Role.ADMIN, Role.CENTRE_MANAGER)
    centre_id = data.get("centre_id")
    if actor.role == Role.CENTRE_MANAGER.value and not centre_id:
        centre_id = actor.centre_id
    if not isinstance(centre_id, str) or not centre_id.strip():
        raise ValidationError("centre_id is required", field="centre_id")
    centre_id = centre_id.strip()
    require_centre_access(actor, centre_id)
    if not ctx.store.get("centres", centre_id):
        raise NotFound("Collection centre not found")

    filename, content_type, size_bytes = validate_upload_request(
        data.get("filename"),
        data.get("content_type"),
        data.get("size_bytes"),
        ctx.config.max_image_bytes,
    )
    img_id = new_id("img")
    ext = ALLOWED_MIME_TYPES[content_type]
    key = f"donations/{centre_id}/{img_id}.{ext}"
    now = ctx.now_iso()

    rec = ImageMetadata(
        id=img_id,
        key=key,
        centre_id=centre_id,
        uploaded_by=actor.user_id,
        filename=filename,
        content_type=content_type,
        size_bytes=size_bytes,
        status=ImageStatus.PENDING.value,
        created_at=now,
        updated_at=now,
    )
    ctx.store.transact([
        Put("images", rec.to_item()),
        audit.entry(ctx, actor.user_id, "image", img_id, "upload_presigned", centre_id=centre_id, content_type=content_type),
    ])

    storage = _get_storage(ctx)
    signed = storage.presign_upload(
        key,
        content_type,
        size_bytes,
        ctx.config.upload_url_ttl_seconds,
        image_id=img_id,
    )
    return {
        "image_id": img_id,
        "key": key,
        "status": rec.status,
        "upload_url": signed.url,
        "method": signed.method,
        "headers": signed.headers,
        "expires_in": signed.expires_in,
    }


def verify_upload(ctx: Context, actor: Actor, image_id: str) -> dict:
    img = _owned_image(ctx, actor, image_id)
    if img["status"] == ImageStatus.VERIFIED.value:
        return img
    if img["status"] == ImageStatus.REJECTED.value:
        raise Conflict("Rejected upload cannot be verified; request a new upload URL")

    storage = _get_storage(ctx)
    try:
        raw = storage.read_bytes(img["key"], ctx.config.max_image_bytes)
        validated = validate_image_bytes(raw, img["content_type"], ctx.config.max_image_bytes)
    except ValidationError as exc:
        storage.delete_object(img["key"])
        try:
            ctx.store.transact([
                Update("images", image_id, set={"status": ImageStatus.REJECTED.value, "updated_at": ctx.now_iso()}, expect={"status": ImageStatus.PENDING.value}),
                audit.entry(ctx, actor.user_id, "image", image_id, "upload_rejected", reason=exc.message),
            ])
        except TransactionFailed:
            pass
        raise

    now = ctx.now_iso()
    try:
        ctx.store.transact([
            Update(
                "images",
                image_id,
                set={
                    "status": ImageStatus.VERIFIED.value,
                    "verified_size_bytes": validated.size_bytes,
                    "width": validated.width,
                    "height": validated.height,
                    "sha256": validated.sha256,
                    "updated_at": now,
                },
                expect={"status": ImageStatus.PENDING.value},
            ),
            audit.entry(
                ctx,
                actor.user_id,
                "image",
                image_id,
                "upload_verified",
                size_bytes=validated.size_bytes,
                width=validated.width,
                height=validated.height,
            ),
        ])
    except TransactionFailed:
        cur = ctx.store.get("images", image_id)
        if cur and cur["status"] == ImageStatus.VERIFIED.value:
            return cur
        raise Conflict("Upload state changed while verifying; please retry")
    return ctx.store.get("images", image_id)


def _find_by_key(ctx: Context, centre_id: str, key: str) -> Optional[dict]:
    for img in ctx.store.query("images", "centre_id", centre_id):
        if img.get("key") == key:
            return img
    return None


def prepare_donation_image_links(ctx: Context, centre_id: str, donation_id: str, keys: list[str]) -> list:
    """Validate that every image key belongs to a verified image for `centre_id` and return atomic link ops."""
    if len(set(keys)) != len(keys):
        raise ValidationError("Duplicate image_keys are not allowed", field="image_keys")
    ops = []
    now = ctx.now_iso()
    for key in keys:
        img = _find_by_key(ctx, centre_id, key)
        if not img or img["status"] != ImageStatus.VERIFIED.value:
            raise ValidationError(f"Image '{key}' must be uploaded and verified for this centre", field="image_keys")
        if img.get("donation_id"):
            raise Conflict("Image is already attached to another donation")
        ops.append(
            Update(
                "images",
                img["id"],
                set={"donation_id": donation_id, "updated_at": now},
                expect={"status": ImageStatus.VERIFIED.value, "centre_id": centre_id},
                not_exists=("donation_id",),
            )
        )
    return ops


def attach_images_to_donation(ctx: Context, actor: Actor, donation_id: str, image_keys: list[str]) -> dict:
    don = queries.get_donation(ctx, actor, donation_id)
    if not isinstance(image_keys, list) or not image_keys or not all(isinstance(k, str) and 0 < len(k) <= 300 for k in image_keys):
        raise ValidationError("image_keys must be a non-empty list of verified upload keys", field="image_keys")
    existing = list(don.get("image_keys") or [])
    merged = existing + [k for k in image_keys if k not in existing]
    if len(merged) > MAX_IMAGES_PER_DONATION:
        raise ValidationError(f"A donation can have at most {MAX_IMAGES_PER_DONATION} images", field="image_keys")

    new_keys = [k for k in merged if k not in existing]
    link_ops = prepare_donation_image_links(ctx, don["centre_id"], donation_id, new_keys)
    now = ctx.now_iso()
    try:
        ctx.store.transact(
            [
                Update(
                    "donations",
                    donation_id,
                    set={"image_keys": merged, "updated_at": now},
                    expect={"updated_at": don["updated_at"]},
                ),
                *link_ops,
                audit.entry(ctx, actor.user_id, "donation", donation_id, "images_attached", count=len(new_keys)),
            ]
        )
    except TransactionFailed:
        raise Conflict("Donation or image state changed concurrently; please retry")
    return ctx.store.get("donations", donation_id)


def list_donation_images(ctx: Context, actor: Actor, donation_id: str) -> list[dict]:
    don = queries.get_donation(ctx, actor, donation_id)
    storage = _get_storage(ctx)
    rows = ctx.store.query("images", "donation_id", donation_id)
    if not rows and don.get("image_keys"):
        for k in don["image_keys"]:
            found = _find_by_key(ctx, don["centre_id"], k)
            if found:
                rows.append(found)
    out = []
    for img in rows:
        if img["status"] != ImageStatus.VERIFIED.value:
            continue
        signed = storage.presign_download(
            img["key"],
            img["content_type"],
            ctx.config.download_url_ttl_seconds,
            image_id=img["id"],
        )
        out.append({
            "id": img["id"],
            "key": img["key"],
            "donation_id": donation_id,
            "centre_id": img["centre_id"],
            "filename": img["filename"],
            "content_type": img["content_type"],
            "size_bytes": img.get("verified_size_bytes") or img["size_bytes"],
            "width": img.get("width"),
            "height": img.get("height"),
            "status": img["status"],
            "url": signed.url,
            "expires_in": signed.expires_in,
            "created_at": img["created_at"],
        })
    return out


def delete_donation_image(ctx: Context, actor: Actor, donation_id: str, image_id: str) -> dict:
    don = queries.get_donation(ctx, actor, donation_id)
    img = _owned_image(ctx, actor, image_id)
    if img.get("donation_id") != donation_id and img["key"] not in (don.get("image_keys") or []):
        raise NotFound("Image not found on this donation")
    remaining = [k for k in (don.get("image_keys") or []) if k != img["key"]]
    now = ctx.now_iso()
    try:
        ctx.store.transact([
            Update(
                "donations",
                donation_id,
                set={"image_keys": remaining, "updated_at": now},
                expect={"updated_at": don["updated_at"]},
            ),
            Update(
                "images",
                image_id,
                set={"status": ImageStatus.REJECTED.value, "updated_at": now},
                remove=("donation_id",),
                expect={"status": ImageStatus.VERIFIED.value},
            ),
            audit.entry(ctx, actor.user_id, "donation", donation_id, "image_removed", image_id=image_id),
        ])
    except TransactionFailed:
        raise Conflict("Donation or image state changed concurrently; please retry")
    still_referenced = any(
        d["id"] != donation_id and img["key"] in (d.get("image_keys") or [])
        for d in ctx.store.query("donations", "centre_id", don["centre_id"])
    )
    if not still_referenced:
        _get_storage(ctx).delete_object(img["key"])
    return {"deleted": image_id, "image_keys": remaining}


# ------------------------------------------------------------------ local binary upload fallback
def _require_local_storage(ctx: Context) -> LocalStorageProvider:
    if ctx.config.app_env == "production" or ctx.config.storage_backend != "local":
        raise NotFound("Resource not found")
    storage = _get_storage(ctx)
    if not isinstance(storage, LocalStorageProvider):
        raise NotFound("Resource not found")
    return storage


def handle_local_upload(ctx: Context, image_id: str, query: dict, raw_body, is_b64: bool, content_type: str) -> dict:
    storage = _require_local_storage(ctx)
    storage.verify_signature(image_id, "put", query.get("exp", ""), query.get("sig", ""))
    img = ctx.store.get("images", image_id)
    if not img or img["status"] != ImageStatus.PENDING.value:
        raise NotFound("Upload target not found or already finalized")
    if content_type and content_type.split(";")[0].strip().lower() != img["content_type"]:
        raise ValidationError("Content-Type does not match presigned upload type", field="content_type")
    max_bytes = ctx.config.max_image_bytes
    if is_b64:
        if isinstance(raw_body, str) and len(raw_body) > ((max_bytes + 2) // 3) * 4:
            raise PayloadTooLarge(f"Uploaded file must be at most {max_bytes} bytes")
    elif isinstance(raw_body, (str, bytes, bytearray)) and len(raw_body) > max_bytes:
        raise PayloadTooLarge(f"Uploaded file must be at most {max_bytes} bytes")
    try:
        data = base64.b64decode(raw_body, validate=True) if is_b64 else (raw_body.encode("latin1") if isinstance(raw_body, str) else bytes(raw_body or b""))
    except Exception as exc:
        raise BadRequest("Malformed binary upload payload") from exc
    if len(data) > max_bytes:
        raise PayloadTooLarge(f"Uploaded file must be at most {max_bytes} bytes")
    if not data:
        raise ValidationError(f"Uploaded file must be 1 to {max_bytes} bytes", field="file")
    if len(data) != img["size_bytes"]:
        raise ValidationError("Uploaded file size does not match declared size_bytes", field="size_bytes")
    try:
        ctx.store.transact([
            Update(
                "images",
                image_id,
                set={"local_uploaded_at": ctx.now_iso(), "updated_at": ctx.now_iso()},
                expect={"status": ImageStatus.PENDING.value},
                not_exists=("local_uploaded_at",),
            ),
        ])
    except TransactionFailed:
        raise Conflict("Presigned upload URL has already been used")
    storage.write_bytes(img["key"], data)
    return {"uploaded": True, "image_id": image_id, "bytes": len(data)}


def handle_local_download(ctx: Context, image_id: str, query: dict) -> tuple[bytes, str]:
    storage = _require_local_storage(ctx)
    storage.verify_signature(image_id, "get", query.get("exp", ""), query.get("sig", ""))
    img = ctx.store.get("images", image_id)
    if not img or img["status"] != ImageStatus.VERIFIED.value:
        raise NotFound("Image not found")
    data = storage.read_bytes(img["key"], ctx.config.max_image_bytes)
    return data, img["content_type"]
