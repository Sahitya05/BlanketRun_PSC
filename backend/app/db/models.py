from __future__ import annotations

import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base


def uuid_str() -> str:
    return str(uuid.uuid4())


class UserRole(str, enum.Enum):
    ngo_admin = "ngo_admin"
    centre_manager = "centre_manager"
    shelter_manager = "shelter_manager"
    volunteer = "volunteer"
    platform_admin = "platform_admin"


REGISTRABLE_ROLES = {
    UserRole.ngo_admin,
    UserRole.centre_manager,
    UserRole.shelter_manager,
    UserRole.volunteer,
}


class OrganisationType(str, enum.Enum):
    ngo = "ngo"
    donation_centre = "donation_centre"
    shelter = "shelter"


class DonationCategory(str, enum.Enum):
    blankets = "blankets"
    jackets = "jackets"
    sweaters = "sweaters"
    socks = "socks"
    accessories = "accessories"
    other = "other"


class ItemCondition(str, enum.Enum):
    new = "new"
    like_new = "like_new"
    good = "good"
    fair = "fair"


class RequestUrgency(str, enum.Enum):
    critical = "critical"
    high = "high"
    medium = "medium"
    low = "low"


class RequestStatus(str, enum.Enum):
    open = "open"
    partially_matched = "partially_matched"
    matched = "matched"
    reserved = "reserved"
    in_delivery = "in_delivery"
    fulfilled = "fulfilled"
    cancelled = "cancelled"


class ReservationStatus(str, enum.Enum):
    active = "active"
    cancelled = "cancelled"
    fulfilled = "fulfilled"


class DeliveryStatus(str, enum.Enum):
    assigned = "assigned"
    accepted = "accepted"
    pickup_in_progress = "pickup_in_progress"
    picked_up = "picked_up"
    in_transit = "in_transit"
    delivered = "delivered"
    confirmed_by_shelter = "confirmed_by_shelter"


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    full_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    phone: Mapped[str] = mapped_column(String(40))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[UserRole] = mapped_column(Enum(UserRole, native_enum=False, length=32), index=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    accepted_terms_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    memberships: Mapped[list[OrganisationMember]] = relationship(back_populates="user")
    volunteer_profile: Mapped[VolunteerProfile | None] = relationship(back_populates="user", uselist=False)


class Organisation(TimestampMixin, Base):
    __tablename__ = "organisations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    type: Mapped[OrganisationType] = mapped_column(
        Enum(OrganisationType, native_enum=False, length=32), index=True
    )
    name: Mapped[str] = mapped_column(String(255))
    address: Mapped[str] = mapped_column(Text, default="")
    contact: Mapped[str] = mapped_column(String(255), default="")
    operating_hours: Mapped[str | None] = mapped_column(String(255), nullable=True)
    capacity: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_by_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    members: Mapped[list[OrganisationMember]] = relationship(back_populates="organisation")
    donation_centre: Mapped[DonationCentre | None] = relationship(back_populates="organisation", uselist=False)
    shelter: Mapped[Shelter | None] = relationship(back_populates="organisation", uselist=False)


class OrganisationMember(TimestampMixin, Base):
    __tablename__ = "organisation_members"
    __table_args__ = (UniqueConstraint("user_id", "organisation_id", name="uq_member_user_org"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    organisation_id: Mapped[str] = mapped_column(ForeignKey("organisations.id"), index=True)
    member_role: Mapped[str] = mapped_column(String(64), default="member")

    user: Mapped[User] = relationship(back_populates="memberships")
    organisation: Mapped[Organisation] = relationship(back_populates="members")


class DonationCentre(TimestampMixin, Base):
    __tablename__ = "donation_centres"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    organisation_id: Mapped[str] = mapped_column(ForeignKey("organisations.id"), unique=True)
    manager_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)

    organisation: Mapped[Organisation] = relationship(back_populates="donation_centre")


class Shelter(TimestampMixin, Base):
    __tablename__ = "shelters"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    organisation_id: Mapped[str] = mapped_column(ForeignKey("organisations.id"), unique=True)
    manager_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)

    organisation: Mapped[Organisation] = relationship(back_populates="shelter")


class VolunteerProfile(TimestampMixin, Base):
    __tablename__ = "volunteer_profiles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True)
    location: Mapped[str] = mapped_column(String(255), default="")
    availability: Mapped[str] = mapped_column(String(255), default="")
    preferred_delivery_area: Mapped[str] = mapped_column(String(255), default="")
    transport: Mapped[str | None] = mapped_column(String(255), nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)

    user: Mapped[User] = relationship(back_populates="volunteer_profile")


class EmailVerificationToken(Base):
    __tablename__ = "email_verification_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Donation(TimestampMixin, Base):
    __tablename__ = "donations"
    __table_args__ = (CheckConstraint("quantity >= 0", name="ck_donation_qty_nonneg"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    centre_id: Mapped[str] = mapped_column(ForeignKey("donation_centres.id"), index=True)
    created_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    item_name: Mapped[str] = mapped_column(String(200))
    category: Mapped[DonationCategory] = mapped_column(
        Enum(DonationCategory, native_enum=False, length=32), index=True
    )
    description: Mapped[str] = mapped_column(Text, default="")
    quantity: Mapped[int] = mapped_column(Integer, default=0)
    quantity_reserved: Mapped[int] = mapped_column(Integer, default=0)
    condition: Mapped[ItemCondition] = mapped_column(Enum(ItemCondition, native_enum=False, length=32))
    pickup_location: Mapped[str] = mapped_column(String(255), default="")
    available: Mapped[bool] = mapped_column(Boolean, default=True)
    available_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class DonationImage(TimestampMixin, Base):
    __tablename__ = "donation_images"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    donation_id: Mapped[str] = mapped_column(ForeignKey("donations.id"), index=True)
    file_path: Mapped[str] = mapped_column(String(500))
    content_type: Mapped[str] = mapped_column(String(100))


class ShelterRequest(TimestampMixin, Base):
    __tablename__ = "shelter_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    shelter_id: Mapped[str] = mapped_column(ForeignKey("shelters.id"), index=True)
    created_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    item_name: Mapped[str] = mapped_column(String(200))
    category: Mapped[DonationCategory] = mapped_column(
        Enum(DonationCategory, native_enum=False, length=32), index=True
    )
    required_quantity: Mapped[int] = mapped_column(Integer)
    urgency: Mapped[RequestUrgency] = mapped_column(Enum(RequestUrgency, native_enum=False, length=32))
    description: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    required_by: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[RequestStatus] = mapped_column(
        Enum(RequestStatus, native_enum=False, length=32), default=RequestStatus.open, index=True
    )


class MatchRecord(TimestampMixin, Base):
    __tablename__ = "matches"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    donation_id: Mapped[str] = mapped_column(ForeignKey("donations.id"), index=True)
    request_id: Mapped[str] = mapped_column(ForeignKey("shelter_requests.id"), index=True)
    score: Mapped[float] = mapped_column(Float)
    explanation: Mapped[str] = mapped_column(Text, default="")


class Reservation(TimestampMixin, Base):
    __tablename__ = "reservations"
    __table_args__ = (UniqueConstraint("idempotency_key", name="uq_reservation_idempotency"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    donation_id: Mapped[str] = mapped_column(ForeignKey("donations.id"), index=True)
    request_id: Mapped[str] = mapped_column(ForeignKey("shelter_requests.id"), index=True)
    created_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    quantity: Mapped[int] = mapped_column(Integer)
    status: Mapped[ReservationStatus] = mapped_column(
        Enum(ReservationStatus, native_enum=False, length=32), default=ReservationStatus.active
    )
    idempotency_key: Mapped[str] = mapped_column(String(64), index=True)


class Delivery(TimestampMixin, Base):
    __tablename__ = "deliveries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    reservation_id: Mapped[str] = mapped_column(ForeignKey("reservations.id"), index=True)
    volunteer_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    status: Mapped[DeliveryStatus] = mapped_column(
        Enum(DeliveryStatus, native_enum=False, length=32), default=DeliveryStatus.assigned
    )


class Notification(TimestampMixin, Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    actor_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(100), index=True)
    entity_type: Mapped[str] = mapped_column(String(64))
    entity_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    details: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
