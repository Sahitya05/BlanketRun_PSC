"""Amazon S3 storage adapter using IAM execution roles (no embedded credentials)."""
from typing import Optional

from botocore.exceptions import ClientError

from ..utils.errors import NotFound, ServiceUnavailable, ValidationError
from .providers import PresignedUrl, StorageProvider


class S3StorageProvider(StorageProvider):
    def __init__(self, bucket: str, region: str, client=None):
        self.bucket = bucket
        self.region = region
        if client is None:
            import boto3
            from botocore.config import Config as BotoConfig
            client = boto3.client(
                "s3",
                region_name=region,
                config=BotoConfig(signature_version="s3v4", s3={"addressing_style": "virtual"}),
            )
        self.client = client

    def presign_upload(self, key: str, content_type: str, size_bytes: int, expires_in: int, *, image_id: str) -> PresignedUrl:
        url = self.client.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": self.bucket,
                "Key": key,
                "ContentType": content_type,
                "ContentLength": size_bytes,
            },
            ExpiresIn=expires_in,
            HttpMethod="PUT",
        )
        return PresignedUrl(
            url=url,
            method="PUT",
            headers={"Content-Type": content_type},
            expires_in=expires_in,
        )

    def presign_download(self, key: str, content_type: str, expires_in: int, *, image_id: str) -> PresignedUrl:
        url = self.client.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": self.bucket,
                "Key": key,
                "ResponseContentType": content_type,
                "ResponseContentDisposition": "inline",
            },
            ExpiresIn=expires_in,
            HttpMethod="GET",
        )
        return PresignedUrl(url=url, method="GET", headers={}, expires_in=expires_in)

    def head_object(self, key: str) -> Optional[dict]:
        try:
            return self.client.head_object(Bucket=self.bucket, Key=key)
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "")
            if code in ("404", "NoSuchKey", "NotFound"):
                return None
            raise ServiceUnavailable("Could not inspect uploaded image in storage") from e

    def read_bytes(self, key: str, max_bytes: int) -> bytes:
        head = self.head_object(key)
        if not head:
            raise NotFound("Uploaded image object not found")
        size = int(head.get("ContentLength", 0))
        if size > max_bytes:
            raise ValidationError(f"Uploaded image exceeds maximum size of {max_bytes} bytes", field="file")
        try:
            obj = self.client.get_object(Bucket=self.bucket, Key=key, Range=f"bytes=0-{max_bytes}")
            data = obj["Body"].read(max_bytes + 1)
            if len(data) > max_bytes:
                raise ValidationError(f"Uploaded image exceeds maximum size of {max_bytes} bytes", field="file")
            return data
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code", "")
            if code in ("404", "NoSuchKey"):
                raise NotFound("Uploaded image object not found") from e
            raise ServiceUnavailable("Could not read uploaded image from storage") from e

    def delete_object(self, key: str) -> None:
        try:
            self.client.delete_object(Bucket=self.bucket, Key=key)
        except ClientError:
            pass
