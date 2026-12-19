# Architecture (backend: Phases 2-4)

```mermaid
flowchart LR
  FE[React app - Phase 5] -->|HTTPS + Bearer JWT| APIGW[API Gateway]
  APIGW --> L[Lambda: src/handlers/api.py]
  DEV[Browser/curl locally] -->|HTTP 127.0.0.1| LS[local_server.py - dev only]
  subgraph Edge["API layer - src/api"]
    D[dispatcher: routing, body limits,<br/>strict field allow-lists, CORS,<br/>safe errors, request ids]
    AU[authenticate: verify JWT -> load user from DB -> Actor]
  end
  L --> D
  LS --> D
  D --> AU
  AU -.verify.-> COG[(Cognito JWKS)]
  subgraph Core["Pure business logic - no AWS imports"]
    SV[services/<br/>inventory · shelter_requests · matching · reservations<br/>deliveries · registry · queries · analytics · audit]
  end
  D --> SV
  subgraph Repo["repositories/ - Store interface"]
    B[Store contract<br/>get · scan · query · transact]
    MEM[MemoryStore<br/>local dev + JSON file]
    DDB[DynamoStore<br/>TransactWriteItems]
  end
  SV --> B
  B --- MEM
  B --- DDB
  DDB --> AWS[(Amazon DynamoDB)]
  EB[EventBridge schedule] -->|expire sweep| L
```

**Rules.** Services never import boto3. They receive a `Context(store, clock, config)` and an `Actor`
(user id, role, centre/shelter scope) and raise typed `AppError`s that the API layer maps to HTTP statuses.
Swapping local ↔ AWS is `STORE_BACKEND=memory|dynamodb`. The API layer adds authentication, validation and
authorisation *in front of* the services; the services still re-check roles and ownership, so a new entry point
(CLI, another Lambda) cannot bypass them.

## The one primitive that makes everything safe: `Store.transact`
A list of `Put` / `Update` ops, each with optional `expect` (attribute equals) and `at_least` (numeric ≥) conditions,
committed all-or-nothing. `MemoryStore` checks and applies them under one lock; `DynamoStore` translates them to
`TransactWriteItems` with `ConditionExpression`s evaluated by DynamoDB. Services express *what* must hold; the store
guarantees it holds *at write time*, so frontend/pre-checks are only for friendly messages.

## Claim flow (double-claim prevention)
```mermaid
sequenceDiagram
  participant A as Volunteer A
  participant B as Volunteer B
  participant S as reservations.claim
  participant DB as Store (atomic)
  A->>S: claim 10 blankets (key kA)
  B->>S: claim 10 blankets (key kB)
  S->>DB: transact[donation -10 if avail>=10, request -10 if open>=10, +reservation, +delivery, +idempotency, +audit]
  S->>DB: transact[same ops]
  DB-->>S: commit (A)
  DB-->>S: ConditionalCheckFailed @ donation (B)
  S-->>A: reservation + delivery
  S-->>B: 409 insufficient_stock
```
Idempotency: the marker item is part of the same transaction. A retry (or a racing duplicate) finds it and
receives the original reservation (`replayed: true`); the same key with a different payload is rejected.

## Lifecycles
```mermaid
stateDiagram-v2
  [*] --> reserved: claim
  reserved --> pickup_confirmed: confirm pickup
  reserved --> cancelled: cancel (stock released)
  reserved --> expired: TTL elapsed (stock released)
  pickup_confirmed --> in_transit
  in_transit --> delivered: stock moves reserved→delivered
  delivered --> [*]: shelter confirms receipt (confirmed | discrepancy)
```
`available` is a virtual state (an unclaimed donation↔request pairing from the matching engine). Once pickup is
confirmed the reservation can no longer expire or be cancelled.

## Matching (deterministic, not AI)
`score = 100 × (0.40·urgency + 0.25·distance + 0.25·availability + 0.10·age)`, each factor normalised to 0–1
(see `services/matching.py`). Every `Match` carries a per-factor breakdown (raw value, normalised value, weight,
points, plain-language reason). Hard filters: distributable condition, stock > 0, open request, same category,
compatible size. Suggested quantity = `min(available, still-needed)`. Distance is Haversine on stored lat/lng.

## Safety rules enforced in code
- Damaged/unsafe items cannot be registered; `needs_inspection` stock is non-distributable until a manager approves
  it, and the claim transaction re-checks `distributable` server-side.
- Audit records are written in the same transaction as the change they describe.
- Role and ownership checks live in the services (`permissions.py`), so every entry point inherits them.

## Known limits (documented, intentional for the MVP)
- Matching, opportunity lists and analytics read via `Scan` (see DATABASE_SCHEMA.md §10 for the scale path).
- Expiry is evaluated by `expire_due()`; it is scheduled by EventBridge in Phase 10 (and is idempotent, so
  overlapping runs are harmless).
- Notifications (Phase 7) and S3 image upload (presigned URLs) are not yet implemented.
- No application-level rate limiting yet: throttling is configured on API Gateway in the SAM template (Phase 10).

## Security model (Phase 4)
| Concern | Decision |
|---|---|
| Token validation | RS256 only, JWKS by `kid`, `iss`, `exp`, `client_id`, `token_use=access`; fail closed if JWKS unreachable |
| Source of truth for roles | Users table (by Cognito `sub`). Token claims, headers, query/body values are ignored for authorisation |
| Self-registration | Always `VOLUNTEER`; elevation only by an admin, which also requires a valid centre/shelter for manager roles |
| Scope-less managers | Rejected at authentication and in the list services (never fall through to an unscoped query) |
| IDOR | Per-object visibility rules in `services/queries.py`; invisible => 404; ownership re-checked in write services |
| Mass assignment | Per-route allow-list of body fields; unknown keys => 422; servers set `is_seed`, status, counters, owners |
| Injection / traversal | Path ids restricted to `[A-Za-z0-9_-]{1,100}`; DynamoDB expressions use placeholders; no string-built queries |
| Information disclosure | Generic 500s; Cognito errors mapped to non-enumerating messages; tokens/bodies never logged; contacts shown only to people doing the handover; idempotency keys never echoed |
| Abuse limits | 64 KB bodies, 100-row pages, 4 KB tokens, query values <= 200 chars (rate limiting at API Gateway) |
| Demo auth | Off by default; impossible in production (Config + build_deps + local server checks); seed users only; per-process random secret |
| Secrets | None in code. Cognito ids come from env; the Cognito calls are unsigned (no AWS keys); JWKS fetched over HTTPS only |
