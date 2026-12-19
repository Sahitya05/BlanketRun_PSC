"""Audit trail. `entry()` returns a Put so audit records commit atomically with the change they describe."""
import itertools
import uuid
from typing import Optional

from ..models.entities import AuditLog
from ..models.enums import Role
from ..repositories.base import Put
from .context import Actor, Context
from .permissions import require_role


_seq = itertools.count()  # breaks created_at ties in creation order within a process


def entry(ctx: Context, actor_id: str, entity_type: str, entity_id: str, action: str, **details) -> Put:
    rec = AuditLog(
        id=f"aud_{next(_seq):010d}_{uuid.uuid4().hex[:8]}", entity_key=f"{entity_type}#{entity_id}", entity_type=entity_type,
        entity_id=entity_id, action=action, actor_id=actor_id, details=details, created_at=ctx.now_iso(),
    )
    return Put("audit_logs", rec.to_item())


def list_logs(ctx: Context, actor: Actor, entity_type: Optional[str] = None,
              entity_id: Optional[str] = None, limit: int = 100) -> list[dict]:
    require_role(actor, Role.ADMIN)
    if entity_type and entity_id:
        rows = ctx.store.query("audit_logs", "entity_key", f"{entity_type}#{entity_id}", newest_first=True)
    else:
        rows = sorted(ctx.store.scan("audit_logs"), key=lambda r: (r["created_at"], r["id"]), reverse=True)
        if entity_type:
            rows = [r for r in rows if r["entity_type"] == entity_type]
    return rows[:limit]
