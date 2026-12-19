import pytest

from src.models.enums import DeliveryStatus
from src.services.deliveries import ALLOWED, can_transition

S = DeliveryStatus


def test_forward_path_allowed():
    path = [S.AVAILABLE, S.RESERVED, S.PICKUP_CONFIRMED, S.IN_TRANSIT, S.DELIVERED]
    assert all(can_transition(a.value, b.value) for a, b in zip(path, path[1:]))


@pytest.mark.parametrize("a,b", [(S.RESERVED, S.IN_TRANSIT), (S.RESERVED, S.DELIVERED), (S.PICKUP_CONFIRMED, S.DELIVERED),
                                 (S.PICKUP_CONFIRMED, S.CANCELLED), (S.IN_TRANSIT, S.CANCELLED), (S.DELIVERED, S.RESERVED)])
def test_illegal_transitions(a, b):
    assert not can_transition(a.value, b.value)


def test_terminal_states_are_final_and_all_states_covered():
    assert {s.value for s in S} == set(ALLOWED)
    for t in (S.DELIVERED, S.CANCELLED, S.EXPIRED):
        assert ALLOWED[t.value] == set()
