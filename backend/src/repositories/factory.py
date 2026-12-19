from ..config import Config
from .base import Store
from .memory import MemoryStore


def create_store(cfg: Config) -> Store:
    if cfg.store_backend == "memory":
        return MemoryStore(cfg.local_db_path)
    if cfg.store_backend == "dynamodb":
        import boto3  # imported lazily so local mode needs no AWS libraries at runtime
        from .dynamodb import DynamoStore

        client = boto3.client("dynamodb", region_name=cfg.aws_region, endpoint_url=cfg.dynamodb_endpoint)
        return DynamoStore(client, cfg.table_prefix)
    raise ValueError(f"Unknown STORE_BACKEND: {cfg.store_backend}")
