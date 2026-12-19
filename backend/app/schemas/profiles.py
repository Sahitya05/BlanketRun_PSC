from pydantic import BaseModel, Field

from app.db.models import OrganisationType, UserRole


class ProfileResponse(BaseModel):
    role: UserRole
    onboarding_complete: bool
    organisation_id: str | None = None
    organisation_type: OrganisationType | None = None
    organisation_name: str | None = None
    address: str | None = None
    contact: str | None = None
    operating_hours: str | None = None
    capacity: int | None = None
    location: str | None = None
    availability: str | None = None
    preferred_delivery_area: str | None = None
    transport: str | None = None
    latitude: float | None = None
    longitude: float | None = None


class ProfileUpdateRequest(BaseModel):
    organisation_name: str | None = Field(default=None, max_length=255)
    address: str | None = None
    contact: str | None = Field(default=None, max_length=255)
    operating_hours: str | None = Field(default=None, max_length=255)
    capacity: int | None = Field(default=None, ge=0)
    location: str | None = Field(default=None, max_length=255)
    availability: str | None = Field(default=None, max_length=255)
    preferred_delivery_area: str | None = Field(default=None, max_length=255)
    transport: str | None = Field(default=None, max_length=255)
    latitude: float | None = None
    longitude: float | None = None
