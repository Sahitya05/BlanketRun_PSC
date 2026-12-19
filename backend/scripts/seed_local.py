"""Seed the local development database.  Usage: python scripts/seed_local.py [--force]
Refuses to run when APP_ENV=production. Demo accounts are for local development only."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from src.config import Config  # noqa: E402
from src.repositories.factory import create_store  # noqa: E402
from src.seed import seed  # noqa: E402

cfg = Config.from_env()
if cfg.app_env == "production":
    sys.exit("Refusing to seed demo data in production.")
if cfg.store_backend == "memory" and not cfg.local_db_path:
    cfg = Config(**{**cfg.__dict__, "local_db_path": ".local-db.json"})
store = create_store(cfg)
if "--force" in sys.argv and cfg.local_db_path and os.path.exists(cfg.local_db_path):
    os.remove(cfg.local_db_path)
    store = create_store(cfg)
print("Seeded:", seed(store, cfg))
