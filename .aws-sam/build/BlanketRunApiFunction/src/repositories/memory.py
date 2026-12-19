"""Local development store: in-memory, thread-safe, optional JSON persistence.
Mirrors DynamoDB semantics: conditions checked and applied atomically under one lock."""
import json
import os
import threading
from copy import deepcopy
from typing import Optional

from .base import Op, Put, Store, TransactionFailed, Update
from .schema import TABLES, index_for


class MemoryStore(Store):
    def __init__(self, path: Optional[str] = None):
        self._t: dict[str, dict[str, dict]] = {n: {} for n in TABLES}
        self._lock = threading.RLock()
        self._path = path
        if path and os.path.exists(path):
            with open(path) as f:
                for name, rows in json.load(f).items():
                    if name in self._t:
                        self._t[name] = rows

    def _persist(self):
        if self._path:
            tmp = f"{self._path}.tmp"
            with open(tmp, "w") as f:
                json.dump(self._t, f)
            os.replace(tmp, self._path)

    def get(self, table, id):
        with self._lock:
            return deepcopy(self._t[table].get(id))

    def scan(self, table):
        with self._lock:
            return deepcopy(list(self._t[table].values()))

    def query(self, table, field, value, newest_first=False):
        _, rng = index_for(table, field)  # same restriction as DynamoDB: only indexed attributes
        with self._lock:
            rows = [r for r in self._t[table].values() if r.get(field) == value and (rng is None or rng in r)]
            rows.sort(key=lambda r: (r.get(rng) or "", r["id"]), reverse=newest_first)
            return deepcopy(rows)

    def due_reservations(self, now_iso):
        with self._lock:
            rows = [r for r in self._t["reservations"].values() if r["status"] == "active" and r["expires_at"] <= now_iso]
            return deepcopy(sorted(rows, key=lambda r: r["expires_at"]))

    def transact(self, ops: list[Op]) -> None:
        with self._lock:
            seen = set()
            for i, op in enumerate(ops):
                key = (op.table, op.item["id"] if isinstance(op, Put) else op.id)
                if key in seen:
                    raise ValueError("a transaction cannot touch the same item twice")
                seen.add(key)
                cur = self._t[op.table].get(key[1])
                if isinstance(op, Put):
                    if op.if_absent and cur is not None:
                        raise TransactionFailed(i, op)
                    continue
                if cur is None or any(cur.get(k) != v for k, v in op.expect.items()) \
                        or any(cur.get(k, 0) < n for k, n in op.at_least.items()) \
                        or any(cur.get(k) is not None for k in op.not_exists):
                    raise TransactionFailed(i, op)
            for op in ops:  # all conditions passed -> apply
                if isinstance(op, Put):
                    self._t[op.table][op.item["id"]] = deepcopy(op.item)
                else:
                    cur = self._t[op.table][op.id]
                    cur.update(deepcopy(op.set))
                    for k in op.remove:
                        cur.pop(k, None)
                    for k, d in op.add.items():
                        cur[k] = cur.get(k, 0) + d
            self._persist()
