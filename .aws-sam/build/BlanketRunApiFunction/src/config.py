import os
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class Config:
    app_env: str = "development"
    store_backend: str = "memory"            # memory | dynamodb
    table_prefix: str = "blanketrun-dev"
    aws_region: str = "ap-south-1"
    dynamodb_endpoint: Optional[str] = None
    local_db_path: Optional[str] = None      # JSON snapshot for the local store
    reservation_ttl_minutes: int = 60
    require_request_approval: bool = False
    # Matching (must sum to 1.0)
    w_urgency: float = 0.40
    w_distance: float = 0.25
    w_availability: float = 0.25
    w_age: float = 0.10
    distance_ref_km: float = 100.0           # distance at/after which the distance score is 0
    age_ref_days: float = 7.0                # request age at/after which the age score is 1
    max_distance_km: Optional[float] = None  # optional hard cut-off
    # Auth / API
    demo_mode: bool = False                  # development-only demo authentication; refused in production
    cognito_user_pool_id: Optional[str] = None
    cognito_client_id: Optional[str] = None
    cors_origins: tuple = ("http://localhost:5173",)
    max_body_bytes: int = 64 * 1024
    self_registration: bool = True           # new Cognito users get a VOLUNTEER profile on first login
    # Notifications (Phase 7)
    notification_provider: str = "local"     # local | aws
    ses_sender_email: Optional[str] = None
    sns_topic_arn: Optional[str] = None
    notification_max_retries: int = 3
    # Uploads / Storage (Phase 8)
    storage_backend: str = "local"           # local | s3
    upload_bucket: Optional[str] = None
    local_upload_dir: str = ".local-uploads"
    local_upload_base_url: str = "http://127.0.0.1:3001"
    max_image_bytes: int = 5 * 1024 * 1024
    upload_url_ttl_seconds: int = 300
    download_url_ttl_seconds: int = 300

    def __post_init__(self):
        if self.app_env == "production" and self.demo_mode:
            raise ValueError("DEMO_MODE must never be enabled when APP_ENV=production")
        total = self.w_urgency + self.w_distance + self.w_availability + self.w_age
        if abs(total - 1.0) > 1e-9:
            raise ValueError(f"matching weights must sum to 1.0, got {total}")
        if not 1 <= self.max_image_bytes <= 10 * 1024 * 1024:
            raise ValueError("MAX_IMAGE_BYTES must be between 1 and 10485760 bytes")
        if not (1 <= self.upload_url_ttl_seconds <= 900 and 1 <= self.download_url_ttl_seconds <= 900):
            raise ValueError("Signed upload/download URL TTL must be between 1 and 900 seconds")

    @classmethod
    def from_env(cls, env=None) -> "Config":
        e = os.environ if env is None else env
        return cls(
            app_env=e.get("APP_ENV", "development"),
            store_backend=e.get("STORE_BACKEND", "memory"),
            table_prefix=e.get("TABLE_PREFIX", "blanketrun-dev"),
            aws_region=e.get("AWS_REGION", "ap-south-1"),
            dynamodb_endpoint=e.get("DYNAMODB_ENDPOINT") or None,
            local_db_path=e.get("LOCAL_DB_PATH") or None,
            reservation_ttl_minutes=int(e.get("RESERVATION_TTL_MINUTES", "60")),
            require_request_approval=e.get("REQUIRE_REQUEST_APPROVAL", "false").lower() == "true",
            demo_mode=e.get("DEMO_MODE", "false").lower() == "true",
            cognito_user_pool_id=e.get("COGNITO_USER_POOL_ID") or None,
            cognito_client_id=e.get("COGNITO_APP_CLIENT_ID") or None,
            cors_origins=tuple(o.strip() for o in e.get("CORS_ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()),
            max_body_bytes=int(e.get("MAX_BODY_BYTES", str(64 * 1024))),
            self_registration=e.get("SELF_REGISTRATION", "true").lower() == "true",
            notification_provider=e.get("NOTIFICATION_PROVIDER", "local"),
            ses_sender_email=e.get("SES_SENDER_EMAIL") or None,
            sns_topic_arn=e.get("SNS_TOPIC_ARN") or None,
            notification_max_retries=int(e.get("NOTIFICATION_MAX_RETRIES", "3")),
            storage_backend=e.get("STORAGE_BACKEND") or ("s3" if e.get("UPLOAD_BUCKET") else "local"),
            upload_bucket=e.get("UPLOAD_BUCKET") or None,
            local_upload_dir=e.get("LOCAL_UPLOAD_DIR", ".local-uploads"),
            local_upload_base_url=e.get("LOCAL_UPLOAD_BASE_URL", "http://127.0.0.1:3001").rstrip("/"),
            max_image_bytes=int(e.get("MAX_IMAGE_BYTES", str(5 * 1024 * 1024))),
            upload_url_ttl_seconds=int(e.get("UPLOAD_URL_TTL_SECONDS", "300")),
            download_url_ttl_seconds=int(e.get("DOWNLOAD_URL_TTL_SECONDS", "300")),
        )
