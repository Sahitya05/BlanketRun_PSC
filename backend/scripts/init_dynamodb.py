"""Initialize or verify DynamoDB tables for local DynamoDB (e.g. http://localhost:8000) without touching AWS by default."""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import boto3  # noqa: E402
from src.config import Config  # noqa: E402
from src.repositories.dynamodb import ensure_tables, verify_tables  # noqa: E402


def main():
    cfg = Config.from_env()
    parser = argparse.ArgumentParser(description="Initialize or verify BlanketRun DynamoDB tables.")
    parser.add_argument("--endpoint", default=cfg.dynamodb_endpoint or "http://localhost:8000", help="DynamoDB endpoint URL (default: local DynamoDB)")
    parser.add_argument("--prefix", default=cfg.table_prefix, help="Table name prefix (default: TABLE_PREFIX env)")
    parser.add_argument("--verify-only", action="store_true", help="Only verify existing tables without creating any")
    args = parser.parse_args()

    client = boto3.client("dynamodb", region_name=cfg.aws_region, endpoint_url=args.endpoint)
    if not args.verify_only:
        ensure_tables(client, args.prefix)
    report = verify_tables(client, args.prefix)
    print(json.dumps(report, indent=2))
    missing = [name for name, info in report.items() if not info["exists"] or info["missing_gsis"]]
    if missing:
        sys.exit(1)


if __name__ == "__main__":
    main()
