from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.models import (
    REGISTRABLE_ROLES,
    AuditLog,
    EmailVerificationToken,
    PasswordResetToken,
    RefreshToken,
    User,
    UserRole,
)
from app.schemas.auth import RegisterRequest
from app.security.passwords import hash_password, verify_password
from app.security.tokens import create_access_token, hash_token, new_url_token
from app.services.email import send_email
from app.services.profile import is_onboarding_complete


def _expired(value: datetime) -> bool:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value < datetime.now(timezone.utc)


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email.lower()))


def write_audit(db: Session, action: str, user_id: str | None, details: str = "") -> None:
    db.add(
        AuditLog(
            actor_user_id=user_id,
            action=action,
            entity_type="user",
            entity_id=user_id,
            details=details,
        )
    )


def register_user(db: Session, payload: RegisterRequest) -> User:
    if payload.role not in REGISTRABLE_ROLES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This role cannot be selected during registration")
    if get_user_by_email(db, payload.email):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")

    user = User(
        full_name=payload.full_name.strip(),
        email=str(payload.email).lower(),
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        email_verified=False,
        accepted_terms_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()
    issue_email_verification(db, user)
    write_audit(db, "register", user.id, f"role={user.role.value}")
    db.commit()
    db.refresh(user)
    return user


def issue_email_verification(db: Session, user: User) -> str:
    settings = get_settings()
    raw = new_url_token()
    expires = datetime.now(timezone.utc) + timedelta(hours=24)
    db.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=hash_token(raw),
            expires_at=expires,
        )
    )
    link = f"{settings.public_app_url}/verify-email?token={raw}"
    send_email(
        user.email,
        "Verify your BlanketRun email",
        f"Hello {user.full_name},\n\nConfirm your email by opening:\n{link}\n\nThis link expires in 24 hours.",
    )
    return raw


def verify_email(db: Session, raw_token: str) -> None:
    token = db.scalar(
        select(EmailVerificationToken).where(EmailVerificationToken.token_hash == hash_token(raw_token))
    )
    if token is None or token.used_at is not None or _expired(token.expires_at):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid or expired verification token")
    user = db.get(User, token.user_id)
    if user is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid verification token")
    user.email_verified = True
    token.used_at = datetime.now(timezone.utc)
    write_audit(db, "verify_email", user.id)
    db.commit()


def authenticate(db: Session, email: str, password: str) -> User:
    settings = get_settings()
    user = get_user_by_email(db, email)
    if user is None or not verify_password(password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account is disabled")
    if settings.require_email_verification and not user.email_verified:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Please verify your email before signing in")
    return user


def issue_tokens(db: Session, user: User) -> tuple[str, str]:
    settings = get_settings()
    access = create_access_token(user.id, user.role.value)
    raw_refresh = new_url_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_token(raw_refresh),
            expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days),
        )
    )
    write_audit(db, "login", user.id)
    db.commit()
    return access, raw_refresh


def revoke_refresh(db: Session, raw_refresh: str, user_id: str | None = None) -> None:
    token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh)))
    if token is None:
        return
    if user_id and token.user_id != user_id:
        return
    token.revoked_at = datetime.now(timezone.utc)
    write_audit(db, "logout", token.user_id)
    db.commit()


def refresh_session(db: Session, raw_refresh: str) -> tuple[str, str]:
    token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh)))
    now = datetime.now(UTC)
    if token is None or token.revoked_at is not None or _expired(token.expires_at):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")
    user = db.get(User, token.user_id)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")
    token.revoked_at = now
    return issue_tokens(db, user)


def request_password_reset(db: Session, email: str) -> None:
    settings = get_settings()
    user = get_user_by_email(db, email)
    if user is None:
        return
    raw = new_url_token()
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=2),
        )
    )
    db.commit()
    link = f"{settings.public_app_url}/reset-password?token={raw}"
    send_email(
        user.email,
        "Reset your BlanketRun password",
        f"Hello {user.full_name},\n\nReset your password:\n{link}\n\nThis link expires in 2 hours. Ignore this email if you did not request it.",
    )


def reset_password(db: Session, raw_token: str, new_password: str) -> None:
    token = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == hash_token(raw_token)))
    if token is None or token.used_at is not None or _expired(token.expires_at):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid or expired reset token")
    user = db.get(User, token.user_id)
    if user is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid reset token")
    user.password_hash = hash_password(new_password)
    token.used_at = datetime.now(UTC)
    write_audit(db, "reset_password", user.id)
    db.commit()


def user_to_me(db: Session, user: User) -> dict:
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "phone": user.phone,
        "role": user.role,
        "email_verified": user.email_verified,
        "onboarding_complete": is_onboarding_complete(db, user),
        "created_at": user.created_at,
    }


def bootstrap_platform_admin(db: Session, email: str, password: str, full_name: str, token: str) -> User:
    settings = get_settings()
    if not settings.bootstrap_admin_token:
        raise RuntimeError("BOOTSTRAP_ADMIN_TOKEN is not configured")
    if token != settings.bootstrap_admin_token:
        raise RuntimeError("Invalid bootstrap token")
    existing_admin = db.scalar(select(User).where(User.role == UserRole.platform_admin))
    if existing_admin is not None:
        raise RuntimeError("A platform administrator already exists")
    if get_user_by_email(db, email):
        raise RuntimeError("Email already registered")
    user = User(
        full_name=full_name,
        email=email.lower(),
        phone="n/a",
        password_hash=hash_password(password),
        role=UserRole.platform_admin,
        email_verified=True,
        accepted_terms_at=datetime.now(UTC),
    )
    db.add(user)
    write_audit(db, "bootstrap_admin", None, email)
    db.commit()
    db.refresh(user)
    return user
