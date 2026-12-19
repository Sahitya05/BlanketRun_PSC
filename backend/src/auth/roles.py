"""API-facing role names <-> internal role values."""
from ..models.enums import Role

API_TO_INTERNAL = {"NGO_ADMIN": Role.ADMIN.value, "CENTRE_MANAGER": Role.CENTRE_MANAGER.value,
                   "SHELTER_MANAGER": Role.SHELTER_MANAGER.value, "VOLUNTEER": Role.VOLUNTEER.value}
INTERNAL_TO_API = {v: k for k, v in API_TO_INTERNAL.items()}


def to_api(role: str) -> str:
    return INTERNAL_TO_API.get(role, "UNKNOWN")


def from_api(value):
    """Accepts NGO_ADMIN-style or internal names; returns the internal value or the input unchanged (validated later)."""
    return API_TO_INTERNAL.get(value, value)
