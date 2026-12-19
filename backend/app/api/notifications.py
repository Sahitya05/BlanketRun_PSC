from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Notification, User
from app.db.session import get_db
from app.deps import get_current_user


router = APIRouter(
    prefix="/notifications",
    tags=["notifications"]
)


def utc_now():
    """Return current UTC time."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


@router.get("")
def list_notifications(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
) -> list[dict]:

    rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
    ).all()

    return [
        {
            "id": row.id,
            "title": row.title,
            "body": row.body,
            "read_at": row.read_at,
            "created_at": row.created_at,
        }
        for row in rows
    ]


@router.get("/unread-count")
def unread_count(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
) -> dict:

    count = (
        db.scalar(
            select(func.count())
            .select_from(Notification)
            .where(
                Notification.user_id == user.id,
                Notification.read_at.is_(None)
            )
        )
        or 0
    )

    return {
        "count": int(count)
    }


@router.post("/{notification_id}/read")
def mark_read(
    notification_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
) -> dict:

    row = db.get(
        Notification,
        notification_id
    )

    if row is None or row.user_id != user.id:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            "Notification not found"
        )

    row.read_at = utc_now()

    db.commit()

    return {
        "ok": True
    }