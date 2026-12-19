from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    DonationCentre,
    Organisation,
    OrganisationMember,
    OrganisationType,
    Shelter,
    User,
    UserRole,
    VolunteerProfile,
)
from app.schemas.profiles import ProfileUpdateRequest


def _membership(db: Session, user: User) -> OrganisationMember | None:
    return db.scalar(select(OrganisationMember).where(OrganisationMember.user_id == user.id))


def is_onboarding_complete(db: Session, user: User) -> bool:
    if user.role == UserRole.volunteer:
        profile = db.scalar(select(VolunteerProfile).where(VolunteerProfile.user_id == user.id))
        return bool(profile and profile.location.strip() and profile.availability.strip())
    if user.role == UserRole.platform_admin:
        return True
    member = _membership(db, user)
    if member is None:
        return False
    org = db.get(Organisation, member.organisation_id)
    return bool(org and org.name.strip() and org.address.strip())


def get_profile(db: Session, user: User) -> dict:
    base: dict = {
        "role": user.role,
        "onboarding_complete": is_onboarding_complete(db, user),
        "organisation_id": None,
        "organisation_type": None,
        "organisation_name": None,
        "address": None,
        "contact": None,
        "operating_hours": None,
        "capacity": None,
        "location": None,
        "availability": None,
        "preferred_delivery_area": None,
        "transport": None,
        "latitude": None,
        "longitude": None,
    }
    if user.role == UserRole.volunteer:
        profile = db.scalar(select(VolunteerProfile).where(VolunteerProfile.user_id == user.id))
        if profile:
            base.update(
                {
                    "location": profile.location,
                    "availability": profile.availability,
                    "preferred_delivery_area": profile.preferred_delivery_area,
                    "transport": profile.transport,
                    "latitude": profile.latitude,
                    "longitude": profile.longitude,
                }
            )
        return base

    member = _membership(db, user)
    if member:
        org = db.get(Organisation, member.organisation_id)
        if org:
            base.update(
                {
                    "organisation_id": org.id,
                    "organisation_type": org.type,
                    "organisation_name": org.name,
                    "address": org.address,
                    "contact": org.contact,
                    "operating_hours": org.operating_hours,
                    "capacity": org.capacity,
                    "latitude": org.latitude,
                    "longitude": org.longitude,
                }
            )
    return base


def _require(value: str | None, field: str) -> str:
    if not value or not value.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{field} is required")
    return value.strip()


def upsert_profile(db: Session, user: User, payload: ProfileUpdateRequest) -> dict:
    if user.role == UserRole.volunteer:
        profile = db.scalar(select(VolunteerProfile).where(VolunteerProfile.user_id == user.id))
        if profile is None:
            profile = VolunteerProfile(user_id=user.id)
            db.add(profile)
        profile.location = _require(payload.location, "location")
        profile.availability = _require(payload.availability, "availability")
        profile.preferred_delivery_area = (payload.preferred_delivery_area or "").strip()
        profile.transport = payload.transport
        if payload.latitude is not None and payload.longitude is not None:
            profile.latitude = payload.latitude
            profile.longitude = payload.longitude
        db.commit()
        return get_profile(db, user)

    type_map = {
        UserRole.ngo_admin: OrganisationType.ngo,
        UserRole.centre_manager: OrganisationType.donation_centre,
        UserRole.shelter_manager: OrganisationType.shelter,
    }
    org_type = type_map.get(user.role)
    if org_type is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account does not have an organisation profile")

    member = _membership(db, user)
    if member:
        org = db.get(Organisation, member.organisation_id)
        if org is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Organisation not found")
    else:
        org = Organisation(
            type=org_type,
            name="",
            created_by_user_id=user.id,
        )
        db.add(org)
        db.flush()
        db.add(OrganisationMember(user_id=user.id, organisation_id=org.id, member_role="manager"))
        if user.role == UserRole.centre_manager:
            db.add(DonationCentre(organisation_id=org.id, manager_user_id=user.id))
        if user.role == UserRole.shelter_manager:
            db.add(Shelter(organisation_id=org.id, manager_user_id=user.id))

    org.name = _require(payload.organisation_name, "organisation_name")
    org.address = _require(payload.address, "address")
    org.contact = (payload.contact or user.phone).strip()
    if user.role == UserRole.centre_manager:
        org.operating_hours = payload.operating_hours
    if user.role == UserRole.shelter_manager and payload.capacity is not None:
        org.capacity = payload.capacity
    if payload.latitude is not None and payload.longitude is not None:
        org.latitude = payload.latitude
        org.longitude = payload.longitude
    db.commit()
    return get_profile(db, user)
