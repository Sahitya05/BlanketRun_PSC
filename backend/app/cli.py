"""Platform administrator bootstrap. Registration never exposes this role.

Usage (PowerShell):

  $env:BOOTSTRAP_ADMIN_TOKEN = "your-secret"
  python -m app.cli bootstrap-admin --email you@example.com --password "long-password" --name "Platform Admin"
"""

from __future__ import annotations

import argparse
import os
import sys

from app.db.session import SessionLocal, init_db
from app.services.auth import bootstrap_platform_admin


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="BlanketRun CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    boot = sub.add_parser("bootstrap-admin", help="Create the first platform administrator")
    boot.add_argument("--email", required=True)
    boot.add_argument("--password", required=True)
    boot.add_argument("--name", default="Platform Administrator")
    boot.add_argument("--token", default=os.environ.get("BOOTSTRAP_ADMIN_TOKEN", ""))
    args = parser.parse_args(argv)

    if args.command == "bootstrap-admin":
        init_db()
        db = SessionLocal()
        try:
            user = bootstrap_platform_admin(db, args.email, args.password, args.name, args.token)
            print(f"Created platform admin {user.email} ({user.id})")
            return 0
        except Exception as exc:  # noqa: BLE001
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        finally:
            db.close()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
