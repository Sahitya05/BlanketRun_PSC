"""Phase 8 tests: S3 presigned uploads (moto), local fallback, magic-byte validation, DynamoDB metadata, RBAC & IDOR."""
import base64
import struct
import zlib

import boto3
from moto import mock_aws
import pytest

from src.api.app import ConfigError, build_deps, handle_event
from src.config import Config
from src.repositories.dynamodb import DynamoStore, ensure_tables
from src.repositories.memory import MemoryStore
from src.services import registry
from src.services.context import Actor
from src.storage.image_validation import sanitize_filename, validate_image_bytes
from src.storage.providers import LocalStorageProvider
from src.storage.s3_adapter import S3StorageProvider
from src.utils.clock import FixedClock
from src.utils.errors import ValidationError
from tests.api.conftest import Api, seed_user
from tests.conftest import T0


def make_png(width: int = 4, height: int = 4) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"\x00" * (width * height * 3 + height))) + chunk(b"IEND", b"")


def make_jpeg(width: int = 16, height: int = 12) -> bytes:
    sof0 = b"\xFF\xC0" + struct.pack(">HBHHB", 11, 8, height, width, 1) + b"\x01\x11\x00"
    return b"\xFF\xD8\xFF\xE0\x00\x04\x00\x00" + sof0 + b"\xFF\xDA\x00\x04\x00\x00\x00\xFF\xD9"


def make_webp(width: int = 8, height: int = 6) -> bytes:
    # VP8X extended WebP header (30 bytes total)
    vp8x_data = b"\x00\x00\x00\x00" + (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little")
    riff_size = 4 + 8 + len(vp8x_data)
    return b"RIFF" + struct.pack("<I", riff_size) + b"WEBP" + b"VP8X" + struct.pack("<I", len(vp8x_data)) + vp8x_data


def _setup_world(api: Api):
    st = api.deps.ctx.store
    ctx = api.deps.ctx
    seed_user(st, "adm", "admin")
    seed_user(st, "vol0", "volunteer")
    c1 = registry.create_centre(ctx, Actor("adm", "admin"), dict(name="C1", address="1 Rd", city="V", lat=12.9, lng=79.1, contact_name="C1", contact_phone="1"))
    c2 = registry.create_centre(ctx, Actor("adm", "admin"), dict(name="C2", address="2 Rd", city="V", lat=12.9, lng=79.1, contact_name="C2", contact_phone="2"))
    s1 = registry.create_shelter(ctx, Actor("adm", "admin"), dict(name="S1", address="3 Rd", city="V", lat=12.9, lng=79.1, contact_name="S1", contact_phone="3"))
    seed_user(st, "cm1", "centre_manager", centre_id=c1["id"])
    seed_user(st, "cm2", "centre_manager", centre_id=c2["id"])
    seed_user(st, "sm1", "shelter_manager", shelter_id=s1["id"])
    return c1, c2


def test_image_magic_bytes_and_content_validation():
    png = validate_image_bytes(make_png(10, 20), "image/png", 5_000_000)
    assert (png.width, png.height, png.content_type) == (10, 20, "image/png")

    jpg = validate_image_bytes(make_jpeg(32, 24), "image/jpeg", 5_000_000)
    assert (jpg.width, jpg.height, jpg.content_type) == (32, 24, "image/jpeg")

    webp = validate_image_bytes(make_webp(14, 9), "image/webp", 5_000_000)
    assert (webp.width, webp.height, webp.content_type) == (14, 9, "image/webp")

    assert sanitize_filename("../../evil<photo>.png") == "evil_photo_.png"

    # Spoofed HTML/SVG/PNG-as-JPEG rejected
    for bad, mime in [
        (b"<svg onload=alert(1)></svg>", "image/png"),
        (b"<html>not an image</html>", "image/jpeg"),
        (make_png(), "image/jpeg"),
        (make_jpeg()[:-2], "image/jpeg"),
        (b"", "image/png"),
    ]:
        with pytest.raises(ValidationError):
            validate_image_bytes(bad, mime, 5_000_000)

    with pytest.raises(ValidationError):
        validate_image_bytes(make_png(), "image/png", 10)


def test_local_fallback_presign_upload_verify_attach_download_and_delete(tmp_path):
    cfg = Config(demo_mode=True, local_upload_dir=str(tmp_path / "uploads"), cors_origins=("http://localhost:5173",))
    deps = build_deps(cfg, store=MemoryStore())
    deps.ctx.clock = FixedClock(T0)
    api = Api(deps)
    c1, _ = _setup_world(api)

    png_bytes = make_png(12, 8)
    pre = api.post("/uploads/presign", {"filename": "blankets.png", "content_type": "image/png", "size_bytes": len(png_bytes)}, "cm1")
    assert pre.status == 200 and pre.json["method"] == "PUT" and pre.json["upload_url"].startswith("http://127.0.0.1:3001/uploads/local/")
    img_id = pre.json["image_id"]

    # Extract path + query from signed local URL and upload raw bytes
    path_q = pre.json["upload_url"].split("http://127.0.0.1:3001", 1)[1]
    path, qs_str = path_q.split("?", 1)
    query = dict(kv.split("=", 1) for kv in qs_str.split("&"))

    # Bad signature rejected with 403
    bad_ev = {"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": {**query, "sig": "deadbeef"}, "body": base64.b64encode(png_bytes).decode(), "isBase64Encoded": True}
    assert handle_event(bad_ev, deps)["statusCode"] == 403

    # Valid upload succeeds
    put_ev = {"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": query, "body": base64.b64encode(png_bytes).decode(), "isBase64Encoded": True}
    assert handle_event(put_ev, deps)["statusCode"] == 200

    # Verify image metadata
    ver = api.post(f"/uploads/{img_id}/verify", {}, "cm1")
    assert ver.status == 200 and ver.json["status"] == "verified" and ver.json["width"] == 12 and ver.json["height"] == 8

    # Register donation with verified image_key
    don = api.post("/donations", {"category": "blankets", "quantity": 10, "condition": "new", "image_keys": [pre.json["key"]]}, "cm1")
    assert don.status == 201 and don.json["image_keys"] == [pre.json["key"]]

    # List donation images returns signed download URL that streams exact PNG bytes
    imgs = api.get(f"/donations/{don.json['id']}/images", "cm1")
    assert imgs.status == 200 and len(imgs.json["items"]) == 1
    dl_path_q = imgs.json["items"][0]["url"].split("http://127.0.0.1:3001", 1)[1]
    dl_path, dl_qs = dl_path_q.split("?", 1)
    dl_query = dict(kv.split("=", 1) for kv in dl_qs.split("&"))
    dl_res = handle_event({"httpMethod": "GET", "path": dl_path, "headers": {}, "queryStringParameters": dl_query, "body": None, "isBase64Encoded": False}, deps)
    assert dl_res["statusCode"] == 200 and dl_res["isBase64Encoded"] is True
    assert base64.b64decode(dl_res["body"]) == png_bytes

    # Delete removes image from donation and disk
    dele = api.call("DELETE", f"/donations/{don.json['id']}/images/{img_id}", user="cm1")
    assert dele.status == 200 and dele.json["image_keys"] == []
    assert api.get(f"/donations/{don.json['id']}/images", "cm1").json["items"] == []


def test_spoofed_upload_is_deleted_and_rejected(tmp_path):
    cfg = Config(demo_mode=True, local_upload_dir=str(tmp_path / "uploads"))
    deps = build_deps(cfg, store=MemoryStore())
    deps.ctx.clock = FixedClock(T0)
    api = Api(deps)
    _setup_world(api)

    fake = b"<html><script>alert(1)</script></html>"
    pre = api.post("/uploads/presign", {"filename": "evil.png", "content_type": "image/png", "size_bytes": len(fake)}, "cm1").json
    path, qs_str = pre["upload_url"].split("http://127.0.0.1:3001", 1)[1].split("?", 1)
    query = dict(kv.split("=", 1) for kv in qs_str.split("&"))
    handle_event({"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": query, "body": base64.b64encode(fake).decode(), "isBase64Encoded": True}, deps)

    ver = api.post(f"/uploads/{pre['image_id']}/verify", {}, "cm1")
    assert ver.status == 422
    assert deps.ctx.storage.head_object(pre["key"]) is None
    assert deps.ctx.store.get("images", pre["image_id"])["status"] == "rejected"


def test_rbac_idor_and_cross_centre_image_protection(tmp_path):
    cfg = Config(demo_mode=True, local_upload_dir=str(tmp_path / "uploads"))
    deps = build_deps(cfg, store=MemoryStore())
    deps.ctx.clock = FixedClock(T0)
    api = Api(deps)
    c1, c2 = _setup_world(api)

    # Volunteers and Shelter Managers get 403
    for u in ("vol0", "sm1"):
        assert api.post("/uploads/presign", {"filename": "a.png", "content_type": "image/png", "size_bytes": 100}, u).status == 403

    # Upload verified image for c1
    png = make_png()
    pre = api.post("/uploads/presign", {"filename": "a.png", "content_type": "image/png", "size_bytes": len(png)}, "cm1").json
    deps.ctx.storage.write_bytes(pre["key"], png)
    assert api.post(f"/uploads/{pre['image_id']}/verify", {}, "cm1").status == 200

    # cm2 cannot presign for c1 (403), verify cm1's image (404), or attach c1's key to cm2's donation (422)
    assert api.post("/uploads/presign", {"centre_id": c1["id"], "filename": "x.png", "content_type": "image/png", "size_bytes": 100}, "cm2").status == 403
    assert api.post(f"/uploads/{pre['image_id']}/verify", {}, "cm2").status == 404
    assert api.post("/donations", {"centre_id": c2["id"], "category": "blankets", "quantity": 5, "condition": "new", "image_keys": [pre["key"]]}, "cm2").status == 422

    # Unverified key rejected on donation registration
    pre_pending = api.post("/uploads/presign", {"filename": "b.png", "content_type": "image/png", "size_bytes": len(png)}, "cm1").json
    assert api.post("/donations", {"category": "blankets", "quantity": 5, "condition": "new", "image_keys": [pre_pending["key"]]}, "cm1").status == 422

    # Valid donation created by cm1; cm2 gets 404 on cm1's donation images
    don = api.post("/donations", {"category": "blankets", "quantity": 5, "condition": "new", "image_keys": [pre["key"]]}, "cm1").json
    assert api.get(f"/donations/{don['id']}/images", "cm2").status == 404
    assert api.call("DELETE", f"/donations/{don['id']}/images/{pre['image_id']}", user="cm2").status == 404


def test_s3_and_dynamodb_presign_verify_persist_and_delete(monkeypatch):
    for k, v in {"AWS_ACCESS_KEY_ID": "test", "AWS_SECRET_ACCESS_KEY": "test", "AWS_DEFAULT_REGION": "ap-south-1"}.items():
        monkeypatch.setenv(k, v)

    with mock_aws():
        s3 = boto3.client("s3", region_name="ap-south-1")
        s3.create_bucket(Bucket="blanketrun-test-uploads", CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        ddb = boto3.client("dynamodb", region_name="ap-south-1")
        ensure_tables(ddb, "p8")

        cfg = Config(demo_mode=True, store_backend="dynamodb", table_prefix="p8", storage_backend="s3", upload_bucket="blanketrun-test-uploads")
        deps = build_deps(cfg, store=DynamoStore(ddb, "p8"))
        deps.ctx.storage = S3StorageProvider("blanketrun-test-uploads", "ap-south-1", client=s3)
        deps.ctx.clock = FixedClock(T0)
        api = Api(deps)
        _setup_world(api)

        # Local fallback endpoint disabled when storage_backend=s3
        assert api.put("/uploads/local/img_1", {}).status == 404

        jpg = make_jpeg(20, 15)
        pre = api.post("/uploads/presign", {"filename": "coat.jpg", "content_type": "image/jpeg", "size_bytes": len(jpg)}, "cm1")
        assert pre.status == 200 and "blanketrun-test-uploads" in pre.json["upload_url"]

        # Simulate direct browser S3 upload into moto bucket
        s3.put_object(Bucket="blanketrun-test-uploads", Key=pre.json["key"], Body=jpg, ContentType="image/jpeg")
        ver = api.post(f"/uploads/{pre.json['image_id']}/verify", {}, "cm1")
        assert ver.status == 200 and ver.json["width"] == 20 and ver.json["height"] == 15

        don = api.post("/donations", {"category": "winter_jackets", "quantity": 6, "condition": "new", "image_keys": [pre.json["key"]]}, "cm1")
        assert don.status == 201

        # Verify DynamoDB persistence across a fresh store instance
        fresh_store = DynamoStore(ddb, "p8")
        assert fresh_store.get("images", pre.json["image_id"])["donation_id"] == don.json["id"]

        imgs = api.get(f"/donations/{don.json['id']}/images", "cm1")
        assert imgs.status == 200 and "X-Amz-Signature" in imgs.json["items"][0]["url"]

        assert api.call("DELETE", f"/donations/{don.json['id']}/images/{pre.json['image_id']}", user="cm1").status == 200
        assert deps.ctx.storage.head_object(pre.json["key"]) is None
        deleted_meta = fresh_store.get("images", pre.json["image_id"])
        assert deleted_meta["status"] == "rejected" and "donation_id" not in deleted_meta
        assert fresh_store.query("images", "donation_id", don.json["id"]) == []


def test_s3_backend_requires_bucket_config():
    with pytest.raises(ConfigError, match="UPLOAD_BUCKET"):
        build_deps(Config(app_env="production", cognito_user_pool_id="p", cognito_client_id="c", storage_backend="s3"))


def test_security_hardening_replay_expiry_traversal_races_and_prod_guard(tmp_path):
    now_ts = [1_700_000_000.0]
    storage = LocalStorageProvider(str(tmp_path / "uploads"), secret="test-hmac-secret", now_fn=lambda: now_ts[0])
    with pytest.raises(ValidationError):
        storage._safe_path("../escape.png")

    cfg = Config(demo_mode=True, local_upload_dir=str(tmp_path / "uploads"), max_image_bytes=2048)
    deps = build_deps(cfg, store=MemoryStore())
    deps.ctx.storage = storage
    deps.ctx.clock = FixedClock(T0)
    api = Api(deps)
    _setup_world(api)

    # Pixel-flood PNG (>40M pixels) & truncated JPEG with premature 0xFFD9 in APP0 & truncated WebP rejected
    bad_png = make_png(10_000, 10_000)
    bad_jpg = b"\xFF\xD8\xFF\xE0\x00\x06\xFF\xD9\x00\x00" + b"\xFF\xC0" + struct.pack(">HBHHB", 11, 8, 12, 16, 1) + b"\x01\x11\x00"
    bad_webp = make_webp(8, 6)[:-4]
    for payload, mime in [(bad_png, "image/png"), (bad_jpg, "image/jpeg"), (bad_webp, "image/webp")]:
        with pytest.raises(ValidationError):
            validate_image_bytes(payload, mime, 5_000_000)

    png = make_png(6, 6)
    pre = api.post("/uploads/presign", {"filename": "photo.png", "content_type": "image/png", "size_bytes": len(png)}, "cm1").json
    path, qs_str = pre["upload_url"].split("http://127.0.0.1:3001", 1)[1].split("?", 1)
    query = dict(kv.split("=", 1) for kv in qs_str.split("&"))

    # Pending image cannot be downloaded locally even with a valid download signature
    dl_url = storage.presign_download(pre["key"], "image/png", 300, image_id=pre["image_id"]).url
    dl_path, dl_qs = dl_url.split("http://127.0.0.1:3001", 1)[1].split("?", 1)
    dl_query = dict(kv.split("=", 1) for kv in dl_qs.split("&"))
    assert handle_event({"httpMethod": "GET", "path": dl_path, "headers": {}, "queryStringParameters": dl_query, "body": None, "isBase64Encoded": False}, deps)["statusCode"] == 404

    # Oversized local PUT rejected with 413 without allocating/decoding oversized file
    oversized_b64 = base64.b64encode(b"x" * 2049).decode()
    over_res = handle_event({"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": query, "body": oversized_b64, "isBase64Encoded": True}, deps)
    assert over_res["statusCode"] == 413

    # Mismatched size_bytes rejected (422) and does not consume upload slot
    wrong_sz = handle_event({"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": query, "body": base64.b64encode(png + b"\x00").decode(), "isBase64Encoded": True}, deps)
    assert wrong_sz["statusCode"] == 422

    # First valid PUT succeeds; immediate replay of same signed PUT URL returns 409 Conflict
    ok_res = handle_event({"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": query, "body": base64.b64encode(png).decode(), "isBase64Encoded": True}, deps)
    assert ok_res["statusCode"] == 200
    replay_res = handle_event({"httpMethod": "PUT", "path": path, "headers": {"Content-Type": "image/png"}, "queryStringParameters": query, "body": base64.b64encode(png).decode(), "isBase64Encoded": True}, deps)
    assert replay_res["statusCode"] == 409

    # Verify, then verify expired download URL -> 403
    assert api.post(f"/uploads/{pre['image_id']}/verify", {}, "cm1").status == 200
    now_ts[0] += 301
    exp_res = handle_event({"httpMethod": "GET", "path": dl_path, "headers": {}, "queryStringParameters": dl_query, "body": None, "isBase64Encoded": False}, deps)
    assert exp_res["statusCode"] == 403

    # Atomic attach race protection: once attached to don1, second donation cannot attach same verified key (409)
    don1 = api.post("/donations", {"category": "blankets", "quantity": 5, "condition": "new", "image_keys": [pre["key"]]}, "cm1")
    assert don1.status == 201
    don2 = api.post("/donations", {"category": "blankets", "quantity": 5, "condition": "new", "image_keys": [pre["key"]]}, "cm1")
    assert don2.status == 409

    # Simulated transaction race via prepare_donation_image_links called twice before commit fails cleanly on 2nd commit
    png2 = make_png(8, 8)
    pre2 = api.post("/uploads/presign", {"filename": "photo2.png", "content_type": "image/png", "size_bytes": len(png2)}, "cm1").json
    storage.write_bytes(pre2["key"], png2)
    assert api.post(f"/uploads/{pre2['image_id']}/verify", {}, "cm1").status == 200
    from src.repositories.base import TransactionFailed
    from src.services import uploads as upload_svc
    ops_a = upload_svc.prepare_donation_image_links(deps.ctx, don1.json["centre_id"], "don_race_a", [pre2["key"]])
    ops_b = upload_svc.prepare_donation_image_links(deps.ctx, don1.json["centre_id"], "don_race_b", [pre2["key"]])
    deps.ctx.store.transact(ops_a)
    with pytest.raises(TransactionFailed):
        deps.ctx.store.transact(ops_b)

    # Production config rejects /uploads/local/* even if storage_backend=local is misconfigured
    prod_deps = build_deps(Config(app_env="production", cognito_user_pool_id="pool", cognito_client_id="client", storage_backend="local"), store=MemoryStore(), verifier=deps.verifier)
    assert handle_event({"httpMethod": "PUT", "path": "/uploads/local/img_1", "headers": {}, "queryStringParameters": {}, "body": None, "isBase64Encoded": False}, prod_deps)["statusCode"] == 404
    assert handle_event({"httpMethod": "GET", "path": "/uploads/local/img_1", "headers": {}, "queryStringParameters": {}, "body": None, "isBase64Encoded": False}, prod_deps)["statusCode"] == 404
