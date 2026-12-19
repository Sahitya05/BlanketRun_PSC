"""Run the local API.  Usage: python scripts/run_local_api.py [--seed] [--port 3001]
Defaults (override with env vars): DEMO_MODE=true, STORE_BACKEND=memory, LOCAL_DB_PATH=.local-db.json
Demo auth is only honoured when APP_ENV is not 'production'."""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("APP_ENV", "development")
os.environ.setdefault("DEMO_MODE", "true")
os.environ.setdefault("LOCAL_DB_PATH", ".local-db.json")
from src.config import Config  # noqa: E402
from src.local_server import serve  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, default=3001)
ap.add_argument("--host", default="127.0.0.1")
ap.add_argument("--seed", action="store_true", help="seed demo data if the database is empty")
a = ap.parse_args()
try:
    serve(Config.from_env(), a.host, a.port, a.seed)
except KeyboardInterrupt:
    pass
