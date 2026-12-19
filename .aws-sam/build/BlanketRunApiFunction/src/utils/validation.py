from enum import Enum
from typing import Optional

from .errors import ValidationError


def positive_int(v, name: str, maximum: int = 100_000) -> int:
    if isinstance(v, bool) or not isinstance(v, int):
        raise ValidationError(f"{name} must be a whole number", field=name)
    if not 1 <= v <= maximum:
        raise ValidationError(f"{name} must be between 1 and {maximum}", field=name)
    return v


def text(v, name: str, *, max_len: int = 200, required: bool = True) -> Optional[str]:
    if v is None or (isinstance(v, str) and not v.strip()):
        if required:
            raise ValidationError(f"{name} is required", field=name)
        return None
    if not isinstance(v, str) or len(v.strip()) > max_len:
        raise ValidationError(f"{name} must be text up to {max_len} characters", field=name)
    return v.strip()


def choice(v, enum: type[Enum], name: str) -> str:
    try:
        return enum(v).value
    except (ValueError, TypeError):
        allowed = ", ".join(e.value for e in enum)
        raise ValidationError(f"{name} must be one of: {allowed}", field=name)


def coords(lat, lng) -> tuple[float, float]:
    for v, n, lim in ((lat, "latitude", 90), (lng, "longitude", 180)):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not -lim <= v <= lim:
            raise ValidationError(f"{n} must be a number between -{lim} and {lim}", field=n)
    return float(lat), float(lng)
