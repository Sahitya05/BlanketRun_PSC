"""Amazon DynamoDB store. Atomicity comes from TransactWriteItems with condition expressions,
which DynamoDB evaluates server-side, so concurrent requests cannot oversell stock."""
import random
import time
from decimal import Decimal
from typing import Optional

from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError

from ..utils.errors import ConcurrencyError
from .base import Op, Put, Store, TransactionFailed, Update
from .schema import TABLES, index_for

_ser, _de = TypeSerializer(), TypeDeserializer()
_RETRYABLE = {"TransactionConflict", "ThrottlingError", "ProvisionedThroughputExceeded"}


def _norm(v):
    if isinstance(v, float):
        return Decimal(repr(v))
    if isinstance(v, dict):
        return {k: _norm(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_norm(x) for x in v]
    return v


def _py(v):
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, dict):
        return {k: _py(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_py(x) for x in v]
    return v


def to_ddb(v):
    return _ser.serialize(_norm(v))


def from_ddb(item: dict) -> dict:
    return {k: _py(_de.deserialize(v)) for k, v in item.items()}


class DynamoStore(Store):
    def __init__(self, client, table_prefix: str, max_retries: int = 6):
        self.client, self.prefix, self.max_retries = client, table_prefix, max_retries

    def _tn(self, table: str) -> str:
        return f"{self.prefix}-{table}"

    def get(self, table, id) -> Optional[dict]:
        r = self.client.get_item(TableName=self._tn(table), Key={"id": {"S": id}}, ConsistentRead=True)
        return from_ddb(r["Item"]) if "Item" in r else None

    def _paged(self, fn, **kw) -> list[dict]:
        out, start = [], None
        while True:
            r = fn(**kw, **({"ExclusiveStartKey": start} if start else {}))
            out += [from_ddb(i) for i in r.get("Items", [])]
            start = r.get("LastEvaluatedKey")
            if not start:
                return out

    def scan(self, table):
        return self._paged(self.client.scan, TableName=self._tn(table), ConsistentRead=True)

    def query(self, table, field, value, newest_first=False):
        index, _ = index_for(table, field)
        return self._paged(
            self.client.query, TableName=self._tn(table), IndexName=index,
            KeyConditionExpression="#h = :h", ExpressionAttributeNames={"#h": field},
            ExpressionAttributeValues={":h": {"S": value}}, ScanIndexForward=not newest_first,
        )

    def due_reservations(self, now_iso):
        return self._paged(
            self.client.query, TableName=self._tn("reservations"), IndexName="status-expires_at-index",
            KeyConditionExpression="#s = :a AND expires_at <= :now",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":a": {"S": "active"}, ":now": {"S": now_iso}},
        )

    # -- transactions -----------------------------------------------------------------
    def _build(self, op: Op) -> dict:
        if isinstance(op, Put):
            item = {"TableName": self._tn(op.table), "Item": {k: to_ddb(v) for k, v in op.item.items()}}
            if op.if_absent:
                item.update(ConditionExpression="attribute_not_exists(#pk)", ExpressionAttributeNames={"#pk": "id"})
            return {"Put": item}
        names, vals, sets, removes, conds = {"#pk": "id"}, {}, [], [], ["attribute_exists(#pk)"]
        for i, (k, v) in enumerate(op.set.items()):
            names[f"#s{i}"], vals[f":s{i}"] = k, to_ddb(v)
            sets.append(f"#s{i} = :s{i}")
        for i, (k, d) in enumerate(op.add.items()):
            names[f"#a{i}"], vals[f":a{i}"] = k, to_ddb(d)
            sets.append(f"#a{i} = #a{i} + :a{i}")
        for i, k in enumerate(op.remove):
            names[f"#r{i}"] = k
            removes.append(f"#r{i}")
        for i, (k, v) in enumerate(op.expect.items()):
            names[f"#e{i}"], vals[f":e{i}"] = k, to_ddb(v)
            conds.append(f"#e{i} = :e{i}")
        for i, (k, n) in enumerate(op.at_least.items()):
            names[f"#g{i}"], vals[f":g{i}"] = k, to_ddb(n)
            conds.append(f"#g{i} >= :g{i}")
        for i, k in enumerate(op.not_exists):
            names[f"#ne{i}"] = k
            conds.append(f"attribute_not_exists(#ne{i})")
        if not sets and not removes:
            raise ValueError("Update needs at least one set/add/remove field")
        expr_parts = []
        if sets:
            expr_parts.append("SET " + ", ".join(sets))
        if removes:
            expr_parts.append("REMOVE " + ", ".join(removes))
        upd = {
            "TableName": self._tn(op.table), "Key": {"id": {"S": op.id}},
            "UpdateExpression": " ".join(expr_parts), "ConditionExpression": " AND ".join(conds),
            "ExpressionAttributeNames": names,
        }
        if vals:
            upd["ExpressionAttributeValues"] = vals
        return {"Update": upd}

    def transact(self, ops: list[Op]) -> None:
        items = [self._build(op) for op in ops]
        for attempt in range(self.max_retries + 1):
            try:
                self.client.transact_write_items(TransactItems=items)
                return
            except ClientError as e:
                if e.response["Error"]["Code"] != "TransactionCanceledException":
                    raise
                codes = [r.get("Code") for r in e.response.get("CancellationReasons", [])]
                if "ConditionalCheckFailed" in codes:
                    i = codes.index("ConditionalCheckFailed")
                    raise TransactionFailed(i, ops[i])
                if _RETRYABLE & set(codes) and attempt < self.max_retries:
                    # Concurrent transactions on the same item: back off with jitter and retry.
                    time.sleep(random.uniform(0, 0.01 * 2 ** attempt))
                    continue
                raise ConcurrencyError("The record is being updated by another request; please retry")


def ensure_tables(client, prefix: str) -> None:
    """Create tables if missing (local/dev/test). Production tables are created by the SAM template."""
    existing = set(client.list_tables().get("TableNames", []))
    for name, gsis in TABLES.items():
        tn = f"{prefix}-{name}"
        if tn not in existing:
            attrs, defs = {"id"}, []
            for iname, (h, r) in gsis.items():
                attrs |= {h} | ({r} if r else set())
                keys = [{"AttributeName": h, "KeyType": "HASH"}] + ([{"AttributeName": r, "KeyType": "RANGE"}] if r else [])
                defs.append({"IndexName": iname, "KeySchema": keys, "Projection": {"ProjectionType": "ALL"}})
            kw = dict(
                TableName=tn, BillingMode="PAY_PER_REQUEST",
                AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
                KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
            )
            if defs:
                kw["GlobalSecondaryIndexes"] = defs
            client.create_table(**kw)
        if name == "idempotency":
            ttl = client.describe_time_to_live(TableName=tn).get("TimeToLiveDescription", {})
            if ttl.get("TimeToLiveStatus") not in ("ENABLED", "ENABLING"):
                client.update_time_to_live(TableName=tn, TimeToLiveSpecification={"Enabled": True, "AttributeName": "ttl"})


def verify_tables(client, prefix: str) -> dict[str, dict]:
    """Read-only check confirming every required table and GSI exists for `prefix`."""
    existing = set(client.list_tables().get("TableNames", []))
    report = {}
    for name, gsis in TABLES.items():
        tn = f"{prefix}-{name}"
        if tn not in existing:
            report[name] = {"exists": False, "missing_gsis": sorted(gsis)}
            continue
        desc = client.describe_table(TableName=tn)["Table"]
        found_gsis = {g["IndexName"] for g in desc.get("GlobalSecondaryIndexes", [])}
        report[name] = {
            "exists": True,
            "status": desc.get("TableStatus"),
            "missing_gsis": sorted(set(gsis) - found_gsis),
        }
    return report
