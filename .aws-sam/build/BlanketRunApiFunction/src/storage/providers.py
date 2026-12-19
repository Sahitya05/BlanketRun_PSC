"""Object storage provider interface and local signed-URL development fallback (no AWS SDK imports)."""
import hashlib
import hmac
import os
import secrets
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from ..utils.errors import Forbidden, NotFound, ValidationError


@dataclass(frozen=True)
class PresignedUrl:
    url: str
    method: str
    headers: dict
    expires_in: int


class StorageProvider(ABC):
    @abstractmethod
    def presign_upload(self, key: str, content_type: str, size_bytes: int, expires_in: int, *, image_id: str) -> PresignedUrl: ...

    @abstractmethod
    def presign_download(self, key: str, content_type: str, expires_in: int, *, image_id: str) -> PresignedUrl: ...

    @abstractmethod
    def head_object(self, key: str) -> Optional[dict]: ...

    @abstractmethod
    def read_bytes(self, key: str, max_bytes: int) -> bytes: ...

    @abstractmethod
    def delete_object(self, key: str) -> None: ...


class LocalStorageProvider(StorageProvider):
    """Stores images on local disk and signs temporary local upload/download URLs via HMAC-SHA256."""

    def __init__(
        self,
        root_dir: str,
        base_url: str = "http://127.0.0.1:3001",
        secret: Optional[str] = None,
        now_fn=time.time,
    ):
        self.root = Path(root_dir).resolve()
        self.base_url = base_url.rstrip("/")
        self._secret = (secret or secrets.token_urlsafe(32)).encode("utf-8")
        self._now = now_fn

    def _safe_path(self, key: str) -> Path:
        clean_key = key.lstrip("/").replace("\\", "/")
        if not clean_key or ".." in clean_key.split("/"):
            raise ValidationError("Invalid storage key", field="key")
        target = (self.root / clean_key).resolve()
        if target != self.root and self.root not in target.parents:
            raise ValidationError("Invalid storage key path", field="key")
        return target

    def sign(self, image_id: str, op: str, exp: int) -> str:
        msg = f"{image_id}|{op}|{exp}".encode("utf-8")
        return hmac.new(self._secret, msg, hashlib.sha256).hexdigest()

    def verify_signature(self, image_id: str, op: str, exp_raw: str, sig: str) -> None:
        try:
            exp = int(exp_raw)
        except (TypeError, ValueError):
            raise Forbidden("Invalid upload signature")
        if exp < int(self._now()):
            raise Forbidden("Upload/download URL has expired")
        expected = self.sign(image_id, op, exp)
        if not sig or not hmac.compare_digest(expected, sig):
            raise Forbidden("Invalid upload signature")

    def presign_upload(self, key: str, content_type: str, size_bytes: int, expires_in: int, *, image_id: str) -> PresignedUrl:
        exp = int(self._now()) + expires_in
        sig = self.sign(image_id, "put", exp)
        url = f"{self.base_url}/uploads/local/{quote(image_id)}?op=put&exp={exp}&sig={sig}"
        return PresignedUrl(
            url=url,
            method="PUT",
            headers={"Content-Type": content_type},
            expires_in=expires_in,
        )

    def presign_download(self, key: str, content_type: str, expires_in: int, *, image_id: str) -> PresignedUrl:
        exp = int(self._now()) + expires_in
        sig = self.sign(image_id, "get", exp)
        url = f"{self.base_url}/uploads/local/{quote(image_id)}?op=get&exp={exp}&sig={sig}"
        return PresignedUrl(url=url, method="GET", headers={}, expires_in=expires_in)

    def write_bytes(self, key: str, data: bytes) -> None:
        target = self._safe_path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(target.suffix + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, target)

    def head_object(self, key: str) -> Optional[dict]:
        target = self._safe_path(key)
        if not target.is_file():
            return None
        return {"ContentLength": target.stat().st_size}

    def read_bytes(self, key: str, max_bytes: int) -> bytes:
        target = self._safe_path(key)
        if not target.is_file():
            raise NotFound("Uploaded image object not found")
        size = target.stat().st_size
        if size > max_bytes:
            raise ValidationError(f"Uploaded image exceeds maximum size of {max_bytes} bytes", field="file")
        return target.read_bytes()

    def delete_object(self, key: str) -> None:
        target = self._safe_path(key)
        if target.is_file():
            target.unlink()
