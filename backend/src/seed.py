"""Demonstration data. Everything is fictional and flagged `is_seed: true` so analytics can separate it from real records.
Built entirely through the service layer, so seeded stock/requests/deliveries obey the same invariants as real ones."""
import random
from datetime import datetime, timedelta, timezone

from .services import deliveries as dlv
from .services import inventory, registry, reservations as rsv, shelter_requests as reqs
from .services.context import Actor, Context
from .utils.clock import FixedClock

ADMIN = Actor("u_admin", "admin")

CENTRES = [  # (name, address, city, lat, lng)
    ("Demo Warm Hands Collection Hub", "Sample Road, Katpadi", "Vellore", 12.9714, 79.1389),
    ("Demo Winter Care Depot", "Sample Street, Gandhi Nagar", "Vellore", 12.9249, 79.1353),
    ("Demo Anantapur Relief Store", "Sample Circle, Clock Tower Area", "Anantapur", 14.6819, 77.6006),
]
SHELTERS = [
    ("Demo Sunrise Night Shelter", "Sample Lane, Sathuvachari", "Vellore", 12.9500, 79.1400),
    ("Demo Hope Street Home", "Sample Colony, Bagayam", "Vellore", 12.8980, 79.1180),
    ("Demo Riverside Shelter", "Sample Nagar, Gudiyatham Road", "Katpadi", 12.9900, 79.1100),
    ("Demo Lakshmi Care Home", "Sample Street, Subhash Road", "Anantapur", 14.6700, 77.5900),
    ("Demo Nightingale Shelter", "Sample Road, Tapovanam", "Anantapur", 14.7000, 77.6200),
]
VOLUNTEERS = ["Asha Demo", "Bala Demo", "Chitra Demo", "Dev Demo", "Esha Demo", "Farid Demo", "Gita Demo", "Hari Demo", "Indu Demo", "Jai Demo"]
CATEGORIES = ["blankets", "winter_jackets", "sweaters", "socks", "winter_accessories", "other_winter_essentials"]
SIZES = {"winter_jackets": ["S", "M", "L", "XL"], "sweaters": ["S", "M", "L"], "socks": ["M", "L"]}


def seed(store, config, now: datetime | None = None, rng_seed: int = 42) -> dict:
    """Populate an empty store. Timestamps spread over the last ~75 days for realistic trends."""
    if store.scan("centres"):
        raise RuntimeError("Store already contains data; refusing to seed (clear it first)")
    now = now or datetime.now(timezone.utc)
    clock = FixedClock(now - timedelta(days=75))
    ctx, rng = Context(store, clock, config), random.Random(rng_seed)
    step = lambda days=0, hours=0: clock.advance(days=days, hours=hours)

    centres = [registry.create_centre(ctx, ADMIN, dict(name=n, address=a, city=c, lat=la, lng=lo, contact_name=f"{n.split()[1]} Coordinator (demo)",
                                                       contact_phone=f"+91 00000 0010{i}", is_seed=True)) for i, (n, a, c, la, lo) in enumerate(CENTRES)]
    shelters = [registry.create_shelter(ctx, ADMIN, dict(name=n, address=a, city=c, lat=la, lng=lo, contact_name=f"{n.split()[1]} Warden (demo)",
                                                         contact_phone=f"+91 00000 0020{i}", capacity=rng.choice([40, 60, 80]), is_seed=True)) for i, (n, a, c, la, lo) in enumerate(SHELTERS)]
    users = [registry.create_user(ctx, ADMIN, dict(id="u_admin", name="NGO Admin Demo", email="admin@demo.invalid", role="admin", is_seed=True))]
    users += [registry.create_user(ctx, ADMIN, dict(id=f"u_centre{i}", name=f"Centre Manager Demo {i+1}", email=f"centre{i+1}@demo.invalid", role="centre_manager", centre_id=c["id"], is_seed=True)) for i, c in enumerate(centres)]
    users += [registry.create_user(ctx, ADMIN, dict(id=f"u_shelter{i}", name=f"Shelter Manager Demo {i+1}", email=f"shelter{i+1}@demo.invalid", role="shelter_manager", shelter_id=s["id"], is_seed=True)) for i, s in enumerate(shelters)]
    vols = [registry.create_user(ctx, ADMIN, dict(id=f"u_vol{i}", name=n, email=f"volunteer{i+1}@demo.invalid", role="volunteer", is_seed=True)) for i, n in enumerate(VOLUNTEERS)]
    volunteers = [Actor(v["id"], "volunteer") for v in vols]
    centre_actors = {c["id"]: Actor(f"u_centre{i}", "centre_manager", centre_id=c["id"]) for i, c in enumerate(centres)}
    shelter_actors = {s["id"]: Actor(f"u_shelter{i}", "shelter_manager", shelter_id=s["id"]) for i, s in enumerate(shelters)}

    donations = []
    for i in range(36):  # 36 inventory records, spread over time
        c, cat = centres[i % 3], CATEGORIES[i % 6]
        cond = "needs_inspection" if i % 9 == 8 else rng.choice(["new", "good", "good"])
        donations.append(inventory.register_donation(ctx, centre_actors[c["id"]], dict(
            centre_id=c["id"], category=cat, quantity=rng.choice([10, 15, 20, 30, 40, 50]), condition=cond,
            size=rng.choice(SIZES[cat]) if cat in SIZES else None, description=f"Demo {cat.replace('_', ' ')} batch", is_seed=True)))
        step(hours=rng.randint(20, 40))

    requests = []
    plan = [("critical", "blankets"), ("high", "blankets"), ("medium", "winter_jackets"), ("critical", "socks"), ("low", "sweaters"),
            ("high", "winter_jackets"), ("medium", "blankets"), ("high", "socks"), ("critical", "blankets"), ("low", "winter_accessories")]
    for i, (urg, cat) in enumerate(plan):
        s = shelters[i % 5]
        requests.append(reqs.create_request(ctx, shelter_actors[s["id"]], dict(
            shelter_id=s["id"], category=cat, quantity=rng.choice([8, 12, 15, 20]), urgency=urg, notes="Demo request", is_seed=True)))
        step(hours=rng.randint(6, 30))

    # Drive some pairings through the real workflow so the dashboards have history.
    outcomes = ["done", "done", "done", "discrepancy", "cancelled", "expired", "transit", "pickup", "reserved", "reserved"]
    from .services import matching
    used, results = set(), []
    for out in outcomes:
        step(hours=rng.randint(4, 24))
        if out == "reserved" and clock.now() < now - timedelta(minutes=10):
            clock.set(now - timedelta(minutes=10))  # still-active claims must be inside their expiry window
        for m in matching.pickup_opportunities(ctx, limit=200):
            if (m.request_id, m.donation_id) in used:
                continue
            used.add((m.request_id, m.donation_id))
            vol = rng.choice(volunteers)
            b = rsv.claim(ctx, vol, donation_id=m.donation_id, request_id=m.request_id, qty=min(m.suggested_qty, 8), idempotency_key=f"seed-{len(results):04d}-claim")
            d = b["delivery"]["id"]
            if out == "cancelled":
                rsv.cancel(ctx, vol, b["reservation"]["id"], "volunteer unavailable")
            elif out == "expired":
                clock.advance(minutes=ctx.config.reservation_ttl_minutes + 5)
                rsv.expire_due(ctx)
            elif out != "reserved":
                step(hours=1); dlv.confirm_pickup(ctx, vol, d)
                if out != "pickup":
                    step(hours=1); dlv.start_transit(ctx, vol, d)
                    if out != "transit":
                        step(hours=2); dlv.confirm_delivery(ctx, vol, d)
                        recv = b["delivery"]["qty"] - (2 if out == "discrepancy" else 0)
                        dlv.confirm_receipt(ctx, shelter_actors[b["delivery"]["shelter_id"]], d, recv, "2 items missing from the box (demo)" if out == "discrepancy" else None)
            results.append((out, d))
            break
    return {"centres": len(centres), "shelters": len(shelters), "users": len(users), "volunteers": len(vols),
            "donations": len(donations), "requests": len(requests), "deliveries": len(results)}
