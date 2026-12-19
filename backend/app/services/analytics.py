from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import (
    Delivery,
    DeliveryStatus,
    Donation,
    Notification,
    RequestStatus,
    Reservation,
    ReservationStatus,
    ShelterRequest,
    User,
    UserRole,
)


def overview(db: Session, user: User) -> dict:
    donation_count = db.scalar(select(func.count()).select_from(Donation)) or 0
    available_qty = db.scalar(select(func.coalesce(func.sum(Donation.quantity), 0))) or 0
    reserved_qty = db.scalar(select(func.coalesce(func.sum(Donation.quantity_reserved), 0))) or 0
    open_requests = (
        db.scalar(select(func.count()).select_from(ShelterRequest).where(ShelterRequest.status == RequestStatus.open))
        or 0
    )
    fulfilled_requests = (
        db.scalar(
            select(func.count()).select_from(ShelterRequest).where(ShelterRequest.status == RequestStatus.fulfilled)
        )
        or 0
    )
    active_deliveries = (
        db.scalar(
            select(func.count())
            .select_from(Delivery)
            .where(Delivery.status != DeliveryStatus.confirmed_by_shelter)
        )
        or 0
    )
    completed_deliveries = (
        db.scalar(
            select(func.count())
            .select_from(Delivery)
            .where(Delivery.status == DeliveryStatus.confirmed_by_shelter)
        )
        or 0
    )
    active_reservations = (
        db.scalar(
            select(func.count()).select_from(Reservation).where(Reservation.status == ReservationStatus.active)
        )
        or 0
    )
    unread = (
        db.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == user.id, Notification.read_at.is_(None))
        )
        or 0
    )

    payload = {
        "total_donations": int(donation_count),
        "available_items": int(available_qty),
        "reserved_items": int(reserved_qty),
        "open_requests": int(open_requests),
        "fulfilled_requests": int(fulfilled_requests),
        "active_deliveries": int(active_deliveries),
        "completed_deliveries": int(completed_deliveries),
        "active_reservations": int(active_reservations),
        "unread_notifications": int(unread),
        "role": user.role.value,
    }
    if user.role == UserRole.volunteer:
        payload["assigned_tasks"] = (
            db.scalar(select(func.count()).select_from(Delivery).where(Delivery.volunteer_user_id == user.id)) or 0
        )
    return payload
