"""UTC time helpers. Fixed-width ISO strings sort lexicographically (needed for range keys)."""
from datetime import datetime, timedelta, timezone

ISO = "%Y-%m-%dT%H:%M:%S.%fZ"


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime(ISO)


def parse_iso(s: str) -> datetime:
    return datetime.strptime(s, ISO).replace(tzinfo=timezone.utc)


class SystemClock:
    def now(self) -> datetime:
        return datetime.now(timezone.utc)


class FixedClock:
    """Controllable clock for tests and seed data."""

    def __init__(self, start: datetime):
        self._now = start

    def now(self) -> datetime:
        return self._now

    def advance(self, **kw) -> None:
        self._now += timedelta(**kw)

    def set(self, dt: datetime) -> None:
        self._now = dt
