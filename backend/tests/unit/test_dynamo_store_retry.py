"""Real DynamoDB cancels one of two overlapping transactions on the same item with TransactionConflict.
moto never produces that, so the retry path is verified here with a scripted fake client."""
import pytest
from botocore.exceptions import ClientError

from src.repositories import dynamodb as ddb
from src.repositories.base import Put, TransactionFailed, Update
from src.utils.errors import ConcurrencyError


def cancelled(*codes):
    return ClientError({"Error": {"Code": "TransactionCanceledException", "Message": "x"},
                        "CancellationReasons": [{"Code": c} for c in codes]}, "TransactWriteItems")


class FakeClient:
    def __init__(self, *script):
        self.script, self.calls = list(script), 0

    def transact_write_items(self, **kw):
        self.calls += 1
        out = self.script.pop(0) if self.script else None
        if isinstance(out, Exception):
            raise out


OPS = [Update("donations", "d1", add={"qty_available": -1}, at_least={"qty_available": 1}), Put("audit_logs", {"id": "a"})]


def store(client, **kw):
    return ddb.DynamoStore(client, "t", **kw)


def test_retries_transaction_conflict_then_succeeds(monkeypatch):
    monkeypatch.setattr(ddb.time, "sleep", lambda s: None)
    c = FakeClient(cancelled("TransactionConflict", "None"), cancelled("ThrottlingError", "None"), None)
    store(c).transact(OPS)
    assert c.calls == 3


def test_conditional_failure_is_not_retried_and_reports_index():
    c = FakeClient(cancelled("ConditionalCheckFailed", "None"))
    with pytest.raises(TransactionFailed) as e:
        store(c).transact(OPS)
    assert e.value.index == 0 and c.calls == 1


def test_gives_up_after_max_retries(monkeypatch):
    monkeypatch.setattr(ddb.time, "sleep", lambda s: None)
    c = FakeClient(*[cancelled("TransactionConflict", "None")] * 10)
    with pytest.raises(ConcurrencyError):
        store(c, max_retries=3).transact(OPS)
    assert c.calls == 4


def test_unrelated_errors_propagate():
    c = FakeClient(ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "TransactWriteItems"))
    with pytest.raises(ClientError):
        store(c).transact(OPS)


def test_expression_building_uses_placeholders_for_reserved_words():
    item = store(FakeClient())._build(Update("reservations", "r1", set={"status": "expired"}, expect={"status": "active"}, at_least={"qty": 2}))["Update"]
    assert "status" not in item["UpdateExpression"] and "status" not in item["ConditionExpression"]  # only #aliases appear
    assert item["ExpressionAttributeNames"]["#s0"] == "status"
