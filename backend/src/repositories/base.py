"""Storage contract. Services depend only on this module, never on boto3.

All multi-record changes go through `transact`, which is all-or-nothing:
  Put    - create an item (fails if it already exists when if_absent=True)
  Update - SET/REMOVE fields and/or ADD deltas to numeric fields, guarded by conditions:
             expect     {attr: value}   attribute must equal value
             at_least   {attr: n}       numeric attribute must be >= n
             not_exists (attr, ...)     attribute must not exist (or be null)
           (the item must exist)
Conditions are evaluated by the store atomically with the write, so they hold under concurrency."""
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Optional, Union

from ..utils.errors import Conflict, NotFound


@dataclass
class Put:
    table: str
    item: dict
    if_absent: bool = True


@dataclass
class Update:
    table: str
    id: str
    set: dict = field(default_factory=dict)
    add: dict = field(default_factory=dict)
    remove: tuple = ()
    expect: dict = field(default_factory=dict)
    at_least: dict = field(default_factory=dict)
    not_exists: tuple = ()


Op = Union[Put, Update]


class TransactionFailed(Exception):
    """A condition failed; `index` is the position of the failing op in the transaction."""

    def __init__(self, index: Optional[int], op: Optional[Op] = None):
        super().__init__(f"transaction failed at op {index}")
        self.index, self.op = index, op


class Store(ABC):
    @abstractmethod
    def get(self, table: str, id: str) -> Optional[dict]: ...

    @abstractmethod
    def scan(self, table: str) -> list[dict]: ...

    @abstractmethod
    def query(self, table: str, field: str, value: str, newest_first: bool = False) -> list[dict]:
        """Items whose indexed attribute `field` equals value, ordered by the index range key."""

    @abstractmethod
    def due_reservations(self, now_iso: str) -> list[dict]:
        """ACTIVE reservations whose expires_at <= now_iso."""

    @abstractmethod
    def transact(self, ops: list[Op]) -> None: ...

    # Conveniences built on transact -------------------------------------------------
    def create(self, table: str, item: dict) -> dict:
        try:
            self.transact([Put(table, item)])
        except TransactionFailed:
            raise Conflict(f"{table} record {item.get('id')} already exists")
        return item

    def update(self, table: str, id: str, set: dict) -> dict:
        try:
            self.transact([Update(table, id, set=set)])
        except TransactionFailed:
            raise NotFound(f"{table} record {id} not found")
        return self.get(table, id)
