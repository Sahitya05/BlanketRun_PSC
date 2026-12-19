from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db.models import User
from app.db.session import get_db
from app.deps import get_current_user
from app.schemas.profiles import ProfileResponse, ProfileUpdateRequest
from app.services.profile import get_profile, upsert_profile

router = APIRouter(prefix="/profiles", tags=["profiles"])


@router.get("/me", response_model=ProfileResponse)
def read_profile(db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> ProfileResponse:
    return ProfileResponse.model_validate(get_profile(db, user))


@router.put("/me", response_model=ProfileResponse)
def update_profile(
    payload: ProfileUpdateRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProfileResponse:
    return ProfileResponse.model_validate(upsert_profile(db, user, payload))
