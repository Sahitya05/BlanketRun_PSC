# Database schema & access patterns

Production database: **Amazon DynamoDB** (on-demand billing). Local development uses `MemoryStore`
(optionally persisted to `.local-db.json`) behind the same `Store` interface. Layout is defined once in
`backend/src/repositories/schema.py` and reused for table creation and the SAM template.
All timestamps are UTC ISO-8601 strings (`2026-12-17T10:00:00.000000Z`, fixed width, so they sort correctly).
Passwords are never stored; identities live in Amazon Cognito.

Every table has partition key `id` (string). GSIs project all attributes.

| Table | GSIs (hash, range) | Notes |
|---|---|---|
| `users` | `role-index` (role) | Profile + role + `centre_id`/`shelter_id` scope. Cognito `sub` = `id` (Phase 4) |
| `centres` | – | Collection centres (lat/lng for Haversine) |
| `shelters` | – | Shelters (lat/lng) |
| `donations` | `centre_id-index` (centre_id, created_at) | Stock counters, see invariants |
| `requests` | `shelter_id-index` (shelter_id, created_at) | Shelter requirements, counters |
| `reservations` | `volunteer_id-index` (volunteer_id, created_at); `status-expires_at-index` (status, expires_at) | Expiry sweep queries the second index |
| `deliveries` | `volunteer_id-index`, `shelter_id-index`, `centre_id-index` (each + created_at) | Delivery lifecycle + receipt |
| `notifications` | `user_id-index` (user_id, created_at) | In-app notifications (Phase 7) |
| `images` | `donation_id-index`, `centre_id-index` (each + created_at) | Donation image upload metadata & verification state (Phase 8) |
| `audit_logs` | `entity_key-index` (entity_key = `type#id`, created_at) | Append-only |
| `idempotency` | – (TTL attribute `ttl`) | One item per `user#claim#client-key`, expires after 24 h |

## Stock invariants (asserted by the test-suite after every scenario)
- Donation: `qty_total = qty_available + qty_reserved + qty_delivered + qty_discarded`, all counters ≥ 0.
- Request: `qty_needed = qty_open + qty_reserved + qty_delivered`, all counters ≥ 0.
- `qty_reserved` of a donation = sum of its `active` + `collected` reservations.

`qty_open` exists because DynamoDB condition expressions cannot do arithmetic (`reserved + q <= needed`);
the remaining need is maintained atomically so the condition is simply `qty_open >= :q`.

## Access patterns
| # | Pattern | Operation |
|---|---|---|
| 1 | Get any record by id | `GetItem` (strongly consistent) |
| 2 | Donations of a centre, oldest→newest | Query `donations/centre_id-index` |
| 3 | Requests of a shelter | Query `requests/shelter_id-index` |
| 4 | A volunteer's claims / deliveries | Query `reservations|deliveries/volunteer_id-index` |
| 5 | A shelter's / centre's incoming & outgoing deliveries | Query `deliveries/shelter_id-index`, `centre_id-index` |
| 6 | Expired, un-collected reservations | Query `reservations/status-expires_at-index` with `status=active AND expires_at <= now` |
| 7 | Audit trail of one entity | Query `audit_logs/entity_key-index` (newest first) |
| 8 | Users by role (e.g. list volunteers) | Query `users/role-index` |
| 9 | Idempotent replay check | `GetItem` on `idempotency` |
| 10 | Matching input (open donations × open requests), admin all-audit view, analytics | `Scan` — acceptable at hackathon scale; scale path: sparse GSI on an `open` attribute, and pre-aggregated counters |

## Atomic operations (`TransactWriteItems`)
| Operation | Items in the transaction | Conditions |
|---|---|---|
| **Claim** | donation (−available, +reserved), request (−open, +reserved), Put reservation, Put delivery, Put idempotency marker, Put audit | `available ≥ q` ∧ `distributable`; request `open` ∧ `qty_open ≥ q`; all Puts `attribute_not_exists` |
| **Cancel / expire** | reservation → cancelled/expired, donation (+available, −reserved), request (+open, −reserved), delivery → cancelled/expired, audit | reservation `active`, delivery `reserved`, reserved ≥ q |
| **Confirm pickup** | reservation → collected, delivery → pickup_confirmed, audit | reservation `active`, delivery `reserved` |
| **Confirm delivery** | reservation → fulfilled, donation (−reserved, +delivered), request (−reserved, +delivered), delivery → delivered, audit | reservation `collected`, delivery `in_transit` |
| **Confirm receipt** | delivery receipt fields, audit | delivery `delivered`, receipt `pending` |
| **Adjust stock / inspect** | donation counters, audit | `available ≥ n` when removing; `condition = needs_inspection` |

Real DynamoDB may cancel overlapping transactions on one item with `TransactionConflict`; `DynamoStore`
retries those with jittered exponential backoff and never retries a failed condition.
