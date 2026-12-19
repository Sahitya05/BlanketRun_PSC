"""Deterministic, explainable matching (NOT machine learning).

score = 100 * (0.40*urgency + 0.25*distance + 0.25*availability + 0.10*age), each factor normalised to [0, 1]:
  urgency       critical 1.0 | high 0.75 | medium 0.5 | low 0.25
  distance      1 - min(haversine_km / distance_ref_km, 1)            (closer is better)
  availability  min(available, still_needed) / still_needed           (share of the need this stock can cover)
  age           min(request_age_days / age_ref_days, 1)               (older requests rise)
Eligibility (hard filters): distributable condition, stock > 0, open request, same category, size compatible.
The suggested quantity never exceeds available stock or the request's remaining need."""
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Optional

from ..config import Config
from ..utils.clock import parse_iso
from ..utils.errors import NotFound
from ..utils.geo import haversine_km
from .context import Context

URGENCY_SCORE = {"critical": 1.0, "high": 0.75, "medium": 0.5, "low": 0.25}


@dataclass(frozen=True)
class Factor:
    name: str
    raw: str
    normalized: float
    weight: float
    points: float       # normalized * weight * 100
    explanation: str


@dataclass(frozen=True)
class Match:
    donation_id: str
    request_id: str
    centre_id: str
    shelter_id: str
    category: str
    suggested_qty: int
    distance_km: float
    score: float
    factors: tuple

    def to_dict(self) -> dict:
        return asdict(self)


def ineligible_reason(donation: dict, request: dict) -> Optional[str]:
    if not donation.get("distributable"):
        return "item condition is not cleared for distribution"
    if donation["qty_available"] < 1:
        return "no stock available"
    if request["status"] != "open":
        return "request is not open"
    if request["qty_open"] < 1:
        return "request is already fully covered"
    if donation["category"] != request["category"]:
        return "category mismatch"
    if request.get("size") and donation.get("size") != request["size"]:
        return "size mismatch"
    return None


def score_match(donation: dict, centre: dict, request: dict, shelter: dict, now: datetime, cfg: Config) -> Optional[Match]:
    if ineligible_reason(donation, request):
        return None
    dist = haversine_km(centre["lat"], centre["lng"], shelter["lat"], shelter["lng"])
    if cfg.max_distance_km is not None and dist > cfg.max_distance_km:
        return None
    need, avail = request["qty_open"], donation["qty_available"]
    qty = min(avail, need)
    age_days = max(0.0, (now - parse_iso(request["created_at"])).total_seconds() / 86400)
    raw = [
        ("Urgency", request["urgency"], URGENCY_SCORE[request["urgency"]], cfg.w_urgency,
         f"{request['urgency']} request"),
        ("Distance", f"{dist:.1f} km", 1 - min(dist / cfg.distance_ref_km, 1.0), cfg.w_distance,
         f"{dist:.1f} km apart; scores 0 at {cfg.distance_ref_km:g} km or more"),
        ("Availability", f"{avail} in stock / {need} needed", qty / need, cfg.w_availability,
         f"stock can cover {qty} of {need} items needed"),
        ("Request age", f"{age_days:.1f} days", min(age_days / cfg.age_ref_days, 1.0), cfg.w_age,
         f"waiting {age_days:.1f} days; maxes out at {cfg.age_ref_days:g} days"),
    ]
    factors = tuple(Factor(n, r, round(v, 4), w, round(v * w * 100, 2), why) for n, r, v, w, why in raw)
    return Match(
        donation_id=donation["id"], request_id=request["id"], centre_id=centre["id"], shelter_id=shelter["id"],
        category=donation["category"], suggested_qty=qty, distance_km=round(dist, 2),
        score=round(sum(f.points for f in factors), 2), factors=factors,
    )


def _rank(matches: list[Match], donations: dict, requests: dict) -> list[Match]:
    return sorted(matches, key=lambda m: (-m.score, m.distance_km, requests[m.request_id]["created_at"], m.donation_id))


def _world(ctx: Context):
    s = ctx.store
    return ({d["id"]: d for d in s.scan("donations")}, {c["id"]: c for c in s.scan("centres")},
            {r["id"]: r for r in s.scan("requests")}, {x["id"]: x for x in s.scan("shelters")})


def _pairs(ctx: Context, donations, centres, requests, shelters, donation_ids=None, request_ids=None) -> list[Match]:
    now, out = ctx.now(), []
    for d in donations.values():
        if donation_ids is not None and d["id"] not in donation_ids:
            continue
        for r in requests.values():
            if request_ids is not None and r["id"] not in request_ids:
                continue
            c, s = centres.get(d["centre_id"]), shelters.get(r["shelter_id"])
            if c and s and (m := score_match(d, c, r, s, now, ctx.config)):
                out.append(m)
    return _rank(out, donations, requests)


def matches_for_request(ctx: Context, request_id: str, limit: int = 10) -> list[Match]:
    """Best collection-centre stock for a shelter request."""
    if not ctx.store.get("requests", request_id):
        raise NotFound("Request not found")
    d, c, r, s = _world(ctx)
    return _pairs(ctx, d, c, r, s, request_ids={request_id})[:limit]


def matches_for_donation(ctx: Context, donation_id: str, limit: int = 10) -> list[Match]:
    """Best shelter requests for a donation."""
    if not ctx.store.get("donations", donation_id):
        raise NotFound("Donation not found")
    d, c, r, s = _world(ctx)
    return _pairs(ctx, d, c, r, s, donation_ids={donation_id})[:limit]


def pickup_opportunities(ctx: Context, limit: int = 50) -> list[Match]:
    """All currently claimable donation->request pairings, best first (the volunteer 'Available' list)."""
    d, c, r, s = _world(ctx)
    return _pairs(ctx, d, c, r, s)[:limit]
