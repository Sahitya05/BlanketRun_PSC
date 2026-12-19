"""Single source of truth for table layout. Every table: partition key `id` (string).
GSIs: {index_name: (hash_attr, range_attr|None)}. Reused by DynamoDB table creation and the SAM template."""

TABLES: dict[str, dict[str, tuple[str, str | None]]] = {
    "users": {"role-index": ("role", None)},
    "centres": {},
    "shelters": {},
    "donations": {"centre_id-index": ("centre_id", "created_at")},
    "requests": {"shelter_id-index": ("shelter_id", "created_at")},
    "reservations": {
        "volunteer_id-index": ("volunteer_id", "created_at"),
        "status-expires_at-index": ("status", "expires_at"),
    },
    "deliveries": {
        "volunteer_id-index": ("volunteer_id", "created_at"),
        "shelter_id-index": ("shelter_id", "created_at"),
        "centre_id-index": ("centre_id", "created_at"),
    },
    "notifications": {"user_id-index": ("user_id", "created_at")},
    "images": {
        "donation_id-index": ("donation_id", "created_at"),
        "centre_id-index": ("centre_id", "created_at"),
    },
    "audit_logs": {"entity_key-index": ("entity_key", "created_at")},
    "idempotency": {},  # TTL attribute: `ttl` (epoch seconds)
}


def index_for(table: str, field: str) -> tuple[str, str | None]:
    """(index_name, range_attr) of the first GSI whose hash key is `field`."""
    for name, (h, r) in TABLES[table].items():
        if h == field:
            return name, r
    raise ValueError(f"No index on {table}.{field}; add a GSI before querying by it")
