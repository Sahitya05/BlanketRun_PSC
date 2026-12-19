"""Admin analytics computed from real records only (nothing fabricated). `source` separates seeded demo data:
all | real | seed. Every figure states how it is derived in docs/API_DOCUMENTATION.md."""
from collections import Counter, defaultdict
from datetime import timedelta
from typing import Optional

from ..models.enums import Role
from ..utils.clock import iso
from ..utils.errors import ValidationError
from .context import Actor, Context
from .permissions import require_role

TERMINAL = {"delivered", "cancelled", "expired"}


def summary(ctx: Context, actor: Actor, source: str = "all") -> dict:
    require_role(actor, Role.ADMIN)
    if source not in ("all", "real", "seed"):
        raise ValidationError("source must be one of: all, real, seed", field="source")
    pick = lambda rows: [r for r in rows if source == "all" or bool(r.get("is_seed")) == (source == "seed")]  # noqa: E731
    s = ctx.store
    donations, requests, deliveries = pick(s.scan("donations")), pick(s.scan("requests")), pick(s.scan("deliveries"))
    shelters, users = pick(s.scan("shelters")), pick(s.scan("users"))
    shelter_names = {x["id"]: x["name"] for x in s.scan("shelters")}
    now = ctx.now()

    inventory = {
        "total_donated": sum(d["qty_total"] for d in donations),
        "available": sum(d["qty_available"] for d in donations if d["distributable"]),
        "awaiting_inspection": sum(d["qty_available"] for d in donations if not d["distributable"]),
        "reserved": sum(d["qty_reserved"] for d in donations),
        "delivered": sum(d["qty_delivered"] for d in donations),
        "discarded": sum(d["qty_discarded"] for d in donations),
    }
    live = [r for r in requests if r["status"] == "open" and r["qty_open"] > 0]
    by_status = Counter(d["status"] for d in deliveries)
    closed = by_status["delivered"] + by_status["cancelled"] + by_status["expired"]
    recent_cut = iso(now - timedelta(days=30))
    active_vols = {d["volunteer_id"] for d in deliveries if d["status"] not in TERMINAL or (d.get("delivered_at") or "") >= recent_cut}

    cats = defaultdict(lambda: Counter())
    for d in donations:
        c = cats[d["category"]]
        c["donated"] += d["qty_total"]; c["available"] += d["qty_available"] if d["distributable"] else 0
        c["reserved"] += d["qty_reserved"]; c["delivered"] += d["qty_delivered"]
    donated_m, delivered_m = Counter(), Counter()
    for d in donations:
        donated_m[d["created_at"][:7]] += d["qty_total"]
    for d in deliveries:
        if d["status"] == "delivered":
            delivered_m[d["delivered_at"][:7]] += d["qty"]
    months = sorted(set(donated_m) | set(delivered_m))[-12:]

    return {
        "generated_at": ctx.now_iso(),
        "data_source": {"filter": source, "seed_records": sum(1 for r in s.scan("donations") + s.scan("requests") + s.scan("deliveries") if r.get("is_seed")),
                        "real_records": sum(1 for r in s.scan("donations") + s.scan("requests") + s.scan("deliveries") if not r.get("is_seed"))},
        "inventory": inventory,
        "volunteers": {"registered": sum(1 for u in users if u["role"] == Role.VOLUNTEER.value and u["active"]), "active_last_30_days": len(active_vols)},
        "shelters": {"registered": len(shelters), "served": len({d["shelter_id"] for d in deliveries if d["status"] == "delivered"})},
        "requests": {
            "pending": sum(1 for r in requests if r["status"] == "pending_approval"), "open": len(live),
            "unfulfilled_demand": sum(r["qty_open"] for r in live),
            "urgent": [{"id": r["id"], "shelter": shelter_names.get(r["shelter_id"]), "category": r["category"], "urgency": r["urgency"], "qty_open": r["qty_open"]}
                       for r in sorted(live, key=lambda r: (r["urgency"] != "critical", r["created_at"])) if r["urgency"] in ("critical", "high")][:10],
        },
        "deliveries": {"by_status": dict(by_status), "completion_rate": round(by_status["delivered"] / closed, 4) if closed else None,
                       "receipt_discrepancies": sum(1 for d in deliveries if d["receipt_status"] == "discrepancy")},
        "by_category": {k: dict(v) for k, v in sorted(cats.items())},
        "monthly": [{"month": m, "donated": donated_m[m], "delivered": delivered_m[m]} for m in months],
    }
