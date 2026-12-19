from dataclasses import dataclass
from typing import Optional

from ..config import Config
from ..repositories.base import Store
from ..utils.clock import iso


@dataclass(frozen=True)
class Actor:
    """Authenticated caller. Built from Cognito claims + the Users table in Phase 4."""
    user_id: str
    role: str
    centre_id: Optional[str] = None
    shelter_id: Optional[str] = None


SYSTEM = Actor("system", "system")


@dataclass
class Context:
    store: Store
    clock: object
    config: Config
    notifier: Optional[object] = None
    storage: Optional[object] = None

    def now(self):
        return self.clock.now()

    def now_iso(self) -> str:
        return iso(self.clock.now())
