from datetime import timedelta

import pytest

from src.config import Config
from src.services import inventory, matching
from src.services.context import Actor
from src.utils.clock import iso
from tests.conftest import T0, build_world, make_request

CFG = Config()


def centre(lat=12.97, lng=79.13, id="c1"): return dict(id=id, lat=lat, lng=lng)
def shelter(lat=12.97, lng=79.13, id="s1"): return dict(id=id, lat=lat, lng=lng)
def donation(**kw): return dict(id="d1", centre_id="c1", category="blankets", size=None, distributable=True, qty_available=10, **kw)
def request(**kw):
    base = dict(id="r1", shelter_id="s1", category="blankets", size=None, urgency="medium", status="open", qty_open=8, created_at=iso(T0))
    return {**base, **kw}


def score(d=None, r=None, c=None, s=None, now=T0, cfg=CFG):
    return matching.score_match(d or donation(), c or centre(), r or request(), s or shelter(), now, cfg)


def test_weights_and_breakdown_are_transparent():
    m = score(r=request(urgency="critical"), now=T0 + timedelta(days=7))
    assert [f.name for f in m.factors] == ["Urgency", "Distance", "Availability", "Request age"]
    assert [f.weight for f in m.factors] == [0.40, 0.25, 0.25, 0.10]
    assert m.score == pytest.approx(100.0)  # critical, 0 km, fully covered, week-old request
    assert m.score == pytest.approx(sum(f.points for f in m.factors))
    assert all(0 <= f.normalized <= 1 and f.explanation for f in m.factors)


def test_urgency_ordering():
    s = {u: score(r=request(urgency=u)).score for u in ["critical", "high", "medium", "low"]}
    assert s["critical"] > s["high"] > s["medium"] > s["low"]
    assert s["critical"] - s["high"] == pytest.approx(0.25 * 0.40 * 100)


def test_closer_scores_higher_and_far_scores_zero_distance_points():
    near, far = score(s=shelter(12.98, 79.14)), score(s=shelter(13.4, 79.14))
    assert near.score > far.score and near.distance_km < far.distance_km
    assert score(s=shelter(14.68, 77.60)).factors[1].normalized == 0


def test_availability_and_age_factors():
    assert score(d=donation(), r=request(qty_open=8)).factors[2].normalized == 1.0
    partial = score(d=dict(donation(), qty_available=4), r=request(qty_open=8))
    assert partial.factors[2].normalized == 0.5 and partial.suggested_qty == 4
    assert score(now=T0 + timedelta(days=3.5)).factors[3].normalized == pytest.approx(0.5)
    assert score(now=T0 + timedelta(days=30)).factors[3].normalized == 1.0


def test_never_suggests_more_than_stock_or_need():
    assert score(d=dict(donation(), qty_available=3), r=request(qty_open=50)).suggested_qty == 3
    assert score(d=dict(donation(), qty_available=50), r=request(qty_open=8)).suggested_qty == 8


@pytest.mark.parametrize("d,r,why", [
    (dict(donation(), distributable=False), request(), "condition"),
    (dict(donation(), qty_available=0), request(), "no stock"),
    (donation(), request(status="cancelled"), "not open"),
    (donation(), request(qty_open=0), "fully covered"),
    (donation(), request(category="socks"), "category"),
    (dict(donation(), size="M"), request(size="L"), "size"),
    (donation(), request(size="L"), "size"),
])
def test_ineligible_pairs_are_excluded(d, r, why):
    assert matching.ineligible_reason(d, r) and why in matching.ineligible_reason(d, r)
    assert score(d=d, r=r) is None


def test_size_match_and_unsized_request_accepts_any():
    assert score(d=dict(donation(), size="M"), r=request(size="M"))
    assert score(d=dict(donation(), size="M"), r=request())


def test_max_distance_cutoff():
    assert score(s=shelter(14.68, 77.60), cfg=Config(max_distance_km=50)) is None


def test_scoring_is_deterministic():
    assert score() == score()


# -- ranking through the service layer ---------------------------------------------------
def test_ranking_prefers_urgent_close_covered(mctx):
    w = build_world(mctx)  # centre Vellore, 10 new blankets, request(8, critical)
    from src.services import registry, shelter_requests as reqs
    far = registry.create_shelter(mctx, w.admin, dict(name="Far", address="x", city="Anantapur", lat=14.68, lng=77.6, contact_name="c", contact_phone="1"))
    far_actor = Actor("smfar", "shelter_manager", shelter_id=far["id"])
    far_req = reqs.create_request(mctx, far_actor, dict(shelter_id=far["id"], category="blankets", quantity=8, urgency="critical"))
    ranked = matching.matches_for_donation(mctx, w.donation["id"])
    assert [m.request_id for m in ranked] == [w.request["id"], far_req["id"]]
    assert ranked[0].score > ranked[1].score
    top = matching.matches_for_request(mctx, w.request["id"])[0]
    assert top.centre_id == w.centre["id"] and top.suggested_qty == 8


def test_needs_inspection_stock_is_never_matched(mctx):
    w = build_world(mctx)
    pending = inventory.register_donation(mctx, w.cm, dict(centre_id=w.centre["id"], category="socks", quantity=50, condition="needs_inspection"))
    make_request(mctx, w, 10, category="socks")
    assert matching.matches_for_donation(mctx, pending["id"]) == []
    inventory.inspect_donation(mctx, w.cm, pending["id"], "good")
    assert len(matching.matches_for_donation(mctx, pending["id"])) == 1


def test_opportunities_list_and_excludes_depleted(mctx):
    w = build_world(mctx)
    assert len(matching.pickup_opportunities(mctx)) == 1
    from src.services import reservations
    reservations.claim(mctx, w.vols[0], donation_id=w.donation["id"], request_id=w.request["id"], qty=8, idempotency_key="key-00000001")
    assert [m.suggested_qty for m in matching.pickup_opportunities(mctx)] == []  # request fully covered
