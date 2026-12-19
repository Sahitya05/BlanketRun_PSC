import pytest

from src.config import Config
from src.repositories.factory import create_store
from src.repositories.memory import MemoryStore
from src.utils.errors import AppError, InsufficientStock, NotFound, ValidationError


def test_factory_memory_and_unknown_backend(tmp_path):
    assert isinstance(create_store(Config()), MemoryStore)
    assert create_store(Config(local_db_path=str(tmp_path / "x.json")))._path.endswith("x.json")
    with pytest.raises(ValueError):
        create_store(Config(store_backend="sqlite"))


def test_factory_dynamodb_uses_prefix_and_endpoint(monkeypatch):
    for k in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        monkeypatch.setenv(k, "test")
    s = create_store(Config(store_backend="dynamodb", table_prefix="bp", dynamodb_endpoint="http://localhost:8000"))
    assert s._tn("donations") == "bp-donations"


def test_errors_serialise_safely_for_the_api():
    assert NotFound("nope").to_dict() == {"error": {"code": "not_found", "message": "nope"}}
    e = InsufficientStock("short", available=2).to_dict()["error"]
    assert (e["code"], e["details"]) == ("insufficient_stock", {"available": 2})
    assert (NotFound.status, ValidationError.status, InsufficientStock.status, AppError.status) == (404, 422, 409, 400)
