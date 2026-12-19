from datetime import datetime, timezone
from math import radians, sin, cos, asin, sqrt
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Header
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.db.models import *
from app.deps import get_current_user, require_roles


router = APIRouter(tags=["winter coordination"])


def utc_now():
    """Return UTC datetime compatible with SQLite."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def org_for(db, user, kind):
    member = db.scalar(
        select(OrganisationMember).where(
            OrganisationMember.user_id == user.id
        )
    )

    if not member:
        raise HTTPException(
            400, "Complete your organisation profile first"
        )

    org = db.get(Organisation, member.organisation_id)

    if not org or org.type != kind:
        raise HTTPException(403, "Organisation role mismatch")

    return org


# ---------------- DONATION SCHEMAS ----------------

class DonationIn(BaseModel):
    item_name: str = Field(min_length=2, max_length=200)
    category: DonationCategory
    description: str = ""
    quantity: int = Field(gt=0)
    condition: ItemCondition = ItemCondition.good
    pickup_location: str = Field(min_length=3)
    available: bool = True


# ---------------- REQUEST SCHEMAS ----------------

class RequestIn(BaseModel):
    item_name: str = Field(min_length=2, max_length=200)
    category: DonationCategory
    required_quantity: int = Field(gt=0)
    urgency: RequestUrgency = RequestUrgency.medium
    description: str = ""
    notes: str = ""
    required_by: datetime | None = None


# ---------------- RESERVATION SCHEMA ----------------

class ReserveIn(BaseModel):
    donation_id: str
    request_id: str
    quantity: int = Field(gt=0)


# ==================================================
# DONATION MANAGEMENT
# ==================================================

@router.post("/centre/donations")
def create_donation(
    payload: DonationIn,
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(UserRole.centre_manager)
    )
):
    org = org_for(
        db, user, OrganisationType.donation_centre
    )

    centre = db.scalar(
        select(DonationCentre).where(
            DonationCentre.organisation_id == org.id
        )
    )

    if not centre:
        raise HTTPException(
            400, "Donation centre profile is incomplete"
        )

    donation = Donation(
        centre_id=centre.id,
        created_by_user_id=user.id,
        **payload.model_dump()
    )

    db.add(donation)
    db.commit()
    db.refresh(donation)

    return {
        "id": donation.id,
        "item_name": donation.item_name,
        "category": donation.category.value,
        "quantity": donation.quantity,
        "available": donation.available
    }


@router.get("/centre/donations")
def list_centre_donations(
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(UserRole.centre_manager)
    )
):
    org = org_for(
        db, user, OrganisationType.donation_centre
    )

    centre = db.scalar(
        select(DonationCentre).where(
            DonationCentre.organisation_id == org.id
        )
    )

    rows = []

    if centre:
        rows = db.scalars(
            select(Donation).where(
                Donation.centre_id == centre.id,
                Donation.archived.is_(False)
            )
        ).all()

    return [
        {
            "id": d.id,
            "item_name": d.item_name,
            "category": d.category.value,
            "quantity": d.quantity,
            "available_quantity": (
                d.quantity - d.quantity_reserved
            ),
            "condition": d.condition.value,
            "pickup_location": d.pickup_location,
            "available": d.available
        }
        for d in rows
    ]


@router.patch("/centre/donations/{donation_id}")
def update_donation(
    donation_id: str,
    payload: DonationIn,
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(UserRole.centre_manager)
    )
):
    org = org_for(
        db, user, OrganisationType.donation_centre
    )

    centre = db.scalar(
        select(DonationCentre).where(
            DonationCentre.organisation_id == org.id
        )
    )

    donation = db.get(Donation, donation_id)

    if (
        not donation
        or not centre
        or donation.centre_id != centre.id
    ):
        raise HTTPException(404, "Donation not found")

    if payload.quantity < donation.quantity_reserved:
        raise HTTPException(
            409,
            "Quantity cannot be below reserved inventory"
        )

    for key, value in payload.model_dump().items():
        setattr(donation, key, value)

    db.commit()

    return {"message": "Donation updated"}


@router.delete("/centre/donations/{donation_id}")
def archive_donation(
    donation_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(UserRole.centre_manager)
    )
):
    org = org_for(
        db, user, OrganisationType.donation_centre
    )

    centre = db.scalar(
        select(DonationCentre).where(
            DonationCentre.organisation_id == org.id
        )
    )

    donation = db.get(Donation, donation_id)

    if (
        not donation
        or not centre
        or donation.centre_id != centre.id
    ):
        raise HTTPException(404, "Donation not found")

    donation.archived = True
    donation.available = False

    db.commit()

    return {"message": "Donation archived"}


# ==================================================
# SHELTER REQUEST MANAGEMENT
# ==================================================

@router.post("/shelter/requests")
def create_request(
    payload: RequestIn,
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(UserRole.shelter_manager)
    )
):
    org = org_for(
        db, user, OrganisationType.shelter
    )

    shelter = db.scalar(
        select(Shelter).where(
            Shelter.organisation_id == org.id
        )
    )

    if not shelter:
        raise HTTPException(
            400, "Shelter profile is incomplete"
        )

    request = ShelterRequest(
        shelter_id=shelter.id,
        created_by_user_id=user.id,
        **payload.model_dump()
    )

    db.add(request)
    db.commit()
    db.refresh(request)

    return {
        "id": request.id,
        "item_name": request.item_name,
        "required_quantity": request.required_quantity,
        "status": request.status.value
    }


@router.get("/shelter/requests")
def list_requests(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    query = select(ShelterRequest)

    if user.role == UserRole.shelter_manager:

        org = org_for(
            db, user, OrganisationType.shelter
        )

        shelter = db.scalar(
            select(Shelter).where(
                Shelter.organisation_id == org.id
            )
        )

        if not shelter:
            return []

        query = query.where(
            ShelterRequest.shelter_id == shelter.id
        )

    rows = db.scalars(
        query.order_by(
            ShelterRequest.created_at.desc()
        )
    ).all()

    return [
        {
            "id": r.id,
            "item_name": r.item_name,
            "category": r.category.value,
            "required_quantity": r.required_quantity,
            "urgency": r.urgency.value,
            "status": r.status.value
        }
        for r in rows
    ]


# ==================================================
# DISTANCE CALCULATION
# ==================================================

def haversine(lat1, lon1, lat2, lon2):

    p1 = radians(lat1)
    p2 = radians(lat2)

    dp = radians(lat2 - lat1)
    dl = radians(lon2 - lon1)

    x = (
        sin(dp / 2) ** 2
        + cos(p1) * cos(p2) * sin(dl / 2) ** 2
    )

    return 6371 * 2 * asin(sqrt(x))


# ==================================================
# SMART DONATION MATCHING
# ==================================================

@router.get("/shelter/requests/{request_id}/matches")
def matches(
    request_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(
            UserRole.shelter_manager,
            UserRole.ngo_admin
        )
    )
):

    request = db.get(ShelterRequest, request_id)

    if not request:
        raise HTTPException(404, "Request not found")

    if user.role == UserRole.shelter_manager:

        org = org_for(
            db, user, OrganisationType.shelter
        )

        shelter = db.scalar(
            select(Shelter).where(
                Shelter.organisation_id == org.id
            )
        )

        if not shelter or request.shelter_id != shelter.id:
            raise HTTPException(
                404, "Request not found"
            )

    shelter = db.get(
        Shelter, request.shelter_id
    )

    shelter_org = db.get(
        Organisation, shelter.organisation_id
    )

    donations = db.scalars(
        select(Donation).where(
            Donation.category == request.category,
            Donation.available.is_(True),
            Donation.archived.is_(False),
            Donation.quantity > Donation.quantity_reserved
        )
    ).all()

    results = []

    urgency_scores = {
        "critical": 1.0,
        "high": 0.8,
        "medium": 0.55,
        "low": 0.3
    }

    urgency_score = urgency_scores[
        request.urgency.value
    ]

    for donation in donations:

        centre = db.get(
            DonationCentre, donation.centre_id
        )

        if not centre:
            continue

        centre_org = db.get(
            Organisation, centre.organisation_id
        )

        if not centre_org:
            continue

        distance = None

        if (
            shelter_org.latitude is not None
            and shelter_org.longitude is not None
            and centre_org.latitude is not None
            and centre_org.longitude is not None
        ):

            distance = haversine(
                shelter_org.latitude,
                shelter_org.longitude,
                centre_org.latitude,
                centre_org.longitude
            )

        distance_score = (
            max(0, 1 - (distance / 500))
            if distance is not None
            else 0.5
        )

        available_quantity = (
            donation.quantity
            - donation.quantity_reserved
        )

        inventory_score = min(
            1,
            available_quantity
            / max(1, request.required_quantity)
        )

        request_created = request.created_at

        if request_created is not None:
            request_created = request_created.replace(
                tzinfo=None
            )

            age_days = (
                utc_now() - request_created
            ).days
        else:
            age_days = 0

        age_score = min(
            1,
            max(0, age_days) / 14
        )

        score = 100 * (
            0.40 * urgency_score
            + 0.25 * distance_score
            + 0.25 * inventory_score
            + 0.10 * age_score
        )

        results.append({
            "donation_id": donation.id,
            "centre": centre_org.name,
            "item_name": donation.item_name,
            "available_quantity": available_quantity,
            "distance_km": (
                round(distance, 1)
                if distance is not None
                else None
            ),
            "score": round(score, 1),
            "explanation": (
                "Category match; score combines urgency, "
                "distance, inventory availability, "
                "and request age."
            )
        })

    return sorted(
        results,
        key=lambda item: item["score"],
        reverse=True
    )


# ==================================================
# RESERVATION MANAGEMENT
# ==================================================

@router.post("/reservations")
def reserve(
    payload: ReserveIn,
    idempotency_key: str = Header(
        min_length=8,
        max_length=64
    ),
    db: Session = Depends(get_db),
    user: User = Depends(
        require_roles(
            UserRole.shelter_manager,
            UserRole.ngo_admin
        )
    )
):

    prior = db.scalar(
        select(Reservation).where(
            Reservation.idempotency_key
            == idempotency_key
        )
    )

    if prior:

        return {
            "id": prior.id,
            "status": prior.status.value,
            "quantity": prior.quantity
        }

    donation = db.get(
        Donation, payload.donation_id
    )

    request = db.get(
        ShelterRequest, payload.request_id
    )

    if (
        not donation
        or not request
        or donation.category != request.category
        or not donation.available
        or donation.archived
    ):

        raise HTTPException(
            404,
            "Compatible donation or request not found"
        )

    if user.role == UserRole.shelter_manager:

        org = org_for(
            db, user, OrganisationType.shelter
        )

        shelter = db.scalar(
            select(Shelter).where(
                Shelter.organisation_id == org.id
            )
        )

        if (
            not shelter
            or request.shelter_id != shelter.id
        ):

            raise HTTPException(
                403,
                "Request does not belong to your shelter"
            )

    if payload.quantity > request.required_quantity:
        raise HTTPException(
            422,
            "Quantity exceeds request"
        )

    # Atomic conditional update prevents overselling.

    result = db.execute(
        update(Donation)
        .where(
            Donation.id == donation.id,
            Donation.quantity
            - Donation.quantity_reserved
            >= payload.quantity
        )
        .values(
            quantity_reserved=(
                Donation.quantity_reserved
                + payload.quantity
            )
        )
    )

    if result.rowcount != 1:

        db.rollback()

        raise HTTPException(
            409,
            "Not enough available inventory"
        )

    reservation = Reservation(
        donation_id=donation.id,
        request_id=request.id,
        created_by_user_id=user.id,
        quantity=payload.quantity,
        idempotency_key=idempotency_key
    )

    db.add(reservation)
    db.commit()
    db.refresh(reservation)

    return {
        "id": reservation.id,
        "status": reservation.status.value,
        "quantity": reservation.quantity
    }


# ==================================================
# NOTIFICATIONS
# ==================================================

@router.get("/notifications")
def notifications(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):

    rows = db.scalars(
        select(Notification)
        .where(
            Notification.user_id == user.id
        )
        .order_by(
            Notification.created_at.desc()
        )
    ).all()

    return [
        {
            "id": notification.id,
            "title": notification.title,
            "body": notification.body,
            "read": notification.read_at is not None
        }
        for notification in rows
    ]


@router.patch("/notifications/{notification_id}/read")
def mark_read(
    notification_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):

    notification = db.get(
        Notification, notification_id
    )

    if (
        not notification
        or notification.user_id != user.id
    ):

        raise HTTPException(
            404,
            "Notification not found"
        )

    notification.read_at = utc_now()

    db.commit()

    return {
        "message": "Marked as read"
    }