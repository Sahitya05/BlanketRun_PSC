"""Role-gated placeholders so authorisation is enforced before later phases add full CRUD."""

from fastapi import APIRouter, Depends

from app.db.models import User, UserRole
from app.deps import require_roles

ngo_router = APIRouter(prefix="/ngo", tags=["ngo"])
centre_router = APIRouter(prefix="/centre", tags=["centre"])
shelter_router = APIRouter(prefix="/shelter", tags=["shelter"])
volunteer_router = APIRouter(prefix="/volunteer", tags=["volunteer"])


@ngo_router.get("/ping")
def ngo_ping(user: User = Depends(require_roles(UserRole.ngo_admin))) -> dict:
    return {"ok": True, "role": user.role.value}


@centre_router.get("/ping")
def centre_ping(user: User = Depends(require_roles(UserRole.centre_manager))) -> dict:
    return {"ok": True, "role": user.role.value}


@shelter_router.get("/ping")
def shelter_ping(user: User = Depends(require_roles(UserRole.shelter_manager))) -> dict:
    return {"ok": True, "role": user.role.value}


@volunteer_router.get("/ping")
def volunteer_ping(user: User = Depends(require_roles(UserRole.volunteer))) -> dict:
    return {"ok": True, "role": user.role.value}
