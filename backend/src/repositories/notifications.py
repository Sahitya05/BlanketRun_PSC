"""Notification persistence repository built strictly on Store (MemoryStore & DynamoStore)."""
from typing import Optional

from ..models.entities import Notification
from ..utils.errors import NotFound
from .base import Put, Store, TransactionFailed, Update


class NotificationRepository:
    def __init__(self, store: Store):
        self.store = store

    def create_idempotent(self, notification: Notification) -> tuple[dict, bool]:
        """Persist notification atomically if absent. Returns (record, created_bool)."""
        item = notification.to_item()
        try:
            self.store.transact([Put("notifications", item, if_absent=True)])
            return item, True
        except TransactionFailed:
            existing = self.store.get("notifications", notification.id)
            return (existing or item), False

    def list_for_user(self, user_id: str, unread_only: bool = False) -> list[dict]:
        rows = self.store.query("notifications", "user_id", user_id, newest_first=True)
        if unread_only:
            rows = [r for r in rows if not r.get("read")]
        return rows

    def unread_count(self, user_id: str) -> int:
        return sum(1 for r in self.store.query("notifications", "user_id", user_id) if not r.get("read"))

    def get_for_user(self, user_id: str, notification_id: str) -> dict:
        rec = self.store.get("notifications", notification_id)
        if not rec or rec.get("user_id") != user_id:
            raise NotFound("Notification not found")
        return rec

    def mark_read(self, user_id: str, notification_id: str, read_at: str) -> dict:
        cur = self.get_for_user(user_id, notification_id)
        if cur.get("read"):
            return cur
        try:
            self.store.transact([
                Update(
                    "notifications",
                    notification_id,
                    set={"read": True, "read_at": read_at},
                    expect={"user_id": user_id},
                )
            ])
        except TransactionFailed:
            raise NotFound("Notification not found")
        return self.get_for_user(user_id, notification_id)

    def mark_all_read(self, user_id: str, read_at: str) -> int:
        unread = self.list_for_user(user_id, unread_only=True)
        count = 0
        for row in unread:
            try:
                self.store.transact([
                    Update(
                        "notifications",
                        row["id"],
                        set={"read": True, "read_at": read_at},
                        expect={"user_id": user_id, "read": False},
                    )
                ])
                count += 1
            except TransactionFailed:
                continue
        return count

    def update_delivery_status(self, notification_id: str, status: str, channels: dict) -> Optional[dict]:
        try:
            self.store.transact([
                Update("notifications", notification_id, set={"delivery_status": status, "channels": channels})
            ])
        except TransactionFailed:
            return None
        return self.store.get("notifications", notification_id)
