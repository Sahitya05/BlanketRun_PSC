"""Pure-Python image format, size, magic-byte, and structural header validation (no native deps)."""
import hashlib
import os
import re
from dataclasses import dataclass

from ..utils.errors import ValidationError

ALLOWED_MIME_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
_MAX_DIMENSION = 20_000
_MAX_PIXELS = 40_000_000
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
_JPEG_SOF_MARKERS = {
    0xC0, 0xC1, 0xC2, 0xC3,
    0xC5, 0xC6, 0xC7,
    0xC9, 0xCA, 0xCB,
    0xCD, 0xCE, 0xCF,
}


@dataclass(frozen=True)
class ValidatedImage:
    content_type: str
    size_bytes: int
    width: int
    height: int
    sha256: str


def sanitize_filename(filename: str) -> str:
    if not isinstance(filename, str) or not filename.strip():
        raise ValidationError("filename is required", field="filename")
    base = os.path.basename(filename.strip().replace("\\", "/"))
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    if not cleaned or len(cleaned) > 120:
        raise ValidationError("filename must be 1 to 120 valid characters", field="filename")
    return cleaned


def validate_upload_request(filename: str, content_type: str, size_bytes: int, max_bytes: int) -> tuple[str, str, int]:
    cleaned = sanitize_filename(filename)
    if not isinstance(content_type, str) or content_type.strip().lower() not in ALLOWED_MIME_TYPES:
        raise ValidationError(
            "Only JPEG, PNG, and WebP images are allowed (image/jpeg, image/png, image/webp)",
            field="content_type",
        )
    mime = content_type.strip().lower()
    if isinstance(size_bytes, bool) or not isinstance(size_bytes, int) or size_bytes < 1 or size_bytes > max_bytes:
        raise ValidationError(f"size_bytes must be between 1 and {max_bytes} bytes", field="size_bytes")
    return cleaned, mime, size_bytes


def _check_dimensions(w: int, h: int, label: str) -> tuple[int, int]:
    if not (1 <= w <= _MAX_DIMENSION and 1 <= h <= _MAX_DIMENSION) or (w * h) > _MAX_PIXELS:
        raise ValidationError(f"{label} dimensions are out of bounds", field="file")
    return w, h


def _parse_png(data: bytes) -> tuple[int, int]:
    if len(data) < 33 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValidationError("File content is not a valid PNG image", field="file")
    if data[8:16] != b"\x00\x00\x00\rIHDR":
        raise ValidationError("PNG image is missing valid IHDR header", field="file")
    if b"IDAT" not in data[33:] or b"IEND" not in data[-16:]:
        raise ValidationError("PNG image is truncated or missing IDAT/IEND", field="file")
    w = int.from_bytes(data[16:20], "big")
    h = int.from_bytes(data[20:24], "big")
    return _check_dimensions(w, h, "PNG")


def _parse_jpeg(data: bytes) -> tuple[int, int]:
    if len(data) < 12 or data[:3] != b"\xFF\xD8\xFF":
        raise ValidationError("File content is not a valid JPEG image", field="file")
    i = 2
    n = len(data)
    while i < n - 1:
        while i < n and data[i] != 0xFF:
            i += 1
        while i < n and data[i] == 0xFF:
            i += 1
        if i >= n:
            break
        marker = data[i]
        i += 1
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            continue
        if marker == 0xD9:
            break
        if i + 2 > n:
            break
        seg_len = int.from_bytes(data[i:i + 2], "big")
        if seg_len < 2 or i + seg_len > n:
            break
        if marker in _JPEG_SOF_MARKERS and seg_len >= 7:
            h = int.from_bytes(data[i + 3:i + 5], "big")
            w = int.from_bytes(data[i + 5:i + 7], "big")
            dims = _check_dimensions(w, h, "JPEG")
            if b"\xFF\xD9" not in data[i + seg_len:]:
                raise ValidationError("JPEG image is truncated or missing EOI marker", field="file")
            return dims
        if marker == 0xDA:  # Start of Scan without SOF
            break
        i += seg_len
    raise ValidationError("JPEG image is missing frame dimensions", field="file")


def _parse_webp(data: bytes) -> tuple[int, int]:
    if len(data) < 28 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValidationError("File content is not a valid WebP image", field="file")
    riff_size = int.from_bytes(data[4:8], "little")
    if riff_size < 12 or len(data) < 8 + riff_size:
        raise ValidationError("WebP image is truncated", field="file")
    chunk = data[12:16]
    if chunk == b"VP8X" and len(data) >= 30:
        w = 1 + int.from_bytes(data[24:27], "little")
        h = 1 + int.from_bytes(data[27:30], "little")
    elif chunk == b"VP8L" and len(data) >= 25 and data[20] == 0x2F:
        bits = int.from_bytes(data[21:25], "little")
        w = (bits & 0x3FFF) + 1
        h = ((bits >> 14) & 0x3FFF) + 1
    elif chunk == b"VP8 " and len(data) >= 30 and data[23:26] == b"\x9d\x01\x2a":
        w = int.from_bytes(data[26:28], "little") & 0x3FFF
        h = int.from_bytes(data[28:30], "little") & 0x3FFF
    else:
        raise ValidationError("Unsupported or malformed WebP image chunk", field="file")
    return _check_dimensions(w, h, "WebP")


def validate_image_bytes(data: bytes, expected_mime: str, max_bytes: int) -> ValidatedImage:
    if not isinstance(data, (bytes, bytearray)) or len(data) < 1:
        raise ValidationError("Uploaded image is empty", field="file")
    if len(data) > max_bytes:
        raise ValidationError(f"Uploaded image exceeds maximum size of {max_bytes} bytes", field="file")
    raw = bytes(data)
    mime = (expected_mime or "").strip().lower()
    if mime == "image/png":
        w, h = _parse_png(raw)
    elif mime == "image/jpeg":
        w, h = _parse_jpeg(raw)
    elif mime == "image/webp":
        w, h = _parse_webp(raw)
    else:
        raise ValidationError("Unsupported image content type", field="content_type")
    return ValidatedImage(
        content_type=mime,
        size_bytes=len(raw),
        width=w,
        height=h,
        sha256=hashlib.sha256(raw).hexdigest(),
    )
