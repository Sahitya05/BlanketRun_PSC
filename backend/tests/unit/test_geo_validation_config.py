import pytest

from src.config import Config
from src.utils.errors import ValidationError
from src.utils.geo import haversine_km
from src.utils.validation import choice, coords, positive_int, text
from src.models.enums import Category


def test_haversine_zero_and_symmetry():
    assert haversine_km(12.9, 79.1, 12.9, 79.1) == 0
    assert haversine_km(12.97, 79.13, 14.68, 77.60) == pytest.approx(haversine_km(14.68, 77.60, 12.97, 79.13))


def test_haversine_known_distances():
    assert haversine_km(0, 0, 0, 1) == pytest.approx(111.19, abs=0.1)                  # 1 degree of longitude at equator
    assert 120 < haversine_km(12.9165, 79.1325, 13.0827, 80.2707) < 130                # Vellore -> Chennai (~125 km)
    assert 245 < haversine_km(12.9714, 79.1389, 14.6819, 77.6006) < 260                # Vellore -> Anantapur (~252 km great-circle)


@pytest.mark.parametrize("bad", [0, -3, 1.5, "5", None, True, 10**7])
def test_positive_int_rejects_invalid(bad):
    with pytest.raises(ValidationError):
        positive_int(bad, "qty")


def test_positive_int_accepts_valid():
    assert positive_int(7, "qty") == 7


def test_text_choice_coords():
    assert text("  hi ", "n") == "hi"
    assert text("  ", "n", required=False) is None
    with pytest.raises(ValidationError):
        text("", "n")
    assert choice("blankets", Category, "category") == "blankets"
    with pytest.raises(ValidationError, match="one of"):
        choice("swords", Category, "category")
    assert coords(12, 79) == (12.0, 79.0)
    for lat, lng in [(91, 0), (0, 181), ("x", 0), (True, 0)]:
        with pytest.raises(ValidationError):
            coords(lat, lng)


def test_config_weights_sum_and_env():
    assert Config().w_urgency + Config().w_distance + Config().w_availability + Config().w_age == pytest.approx(1.0)
    with pytest.raises(ValueError):
        Config(w_urgency=0.9)
    c = Config.from_env({"STORE_BACKEND": "dynamodb", "RESERVATION_TTL_MINUTES": "15", "REQUIRE_REQUEST_APPROVAL": "true"})
    assert (c.store_backend, c.reservation_ttl_minutes, c.require_request_approval) == ("dynamodb", 15, True)
