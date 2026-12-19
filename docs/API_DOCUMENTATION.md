# BlanketRun API

REST/JSON API served by one AWS Lambda behind API Gateway (`backend/src/handlers/api.py`) and, locally, by
`backend/scripts/run_local_api.py` (same dispatcher). Base URL locally: `http://127.0.0.1:3001`.

## 1. Authentication

**Every endpoint except those marked `public` requires `Authorization: Bearer <access token>`.**

### Production: Amazon Cognito
```mermaid
sequenceDiagram
  participant U as Browser
  participant API as API Lambda
  participant C as Cognito
  participant DB as DynamoDB (Users)
  U->>API: POST /auth/register {email, password, name}
  API->>C: SignUp (unsigned, app client without secret)
  API-->>U: 202 "if registrable, a code was sent" (same reply if the email exists)
  U->>API: POST /auth/confirm {email, code}
  U->>API: POST /auth/login {email, password}
  API->>C: InitiateAuth USER_PASSWORD_AUTH
  API-->>U: {access_token, refresh_token, expires_in}
  U->>API: GET /me  (Authorization: Bearer access_token)
  API->>API: verify JWT (RS256 via JWKS, iss, exp, client_id, token_use=access)
  API->>DB: load user by `sub` (first time: create VOLUNTEER profile)
  API-->>U: profile + role (role comes from the DB)
```
Token checks (`src/auth/tokens.py`): RS256 only (`alg=none` and HS256 key-confusion are rejected); signature against the
pool's JWKS selected by `kid` (cached, refreshed on rotation, rate-limited, fail-closed); `iss` equals the pool URL;
`exp`/`nbf` (30 s skew); `token_use == "access"` (ID tokens rejected); `client_id` equals our app client; `sub` present.
Failures return `401` with code `invalid_token` or `token_expired`; the precise reason is logged, never returned.

**Roles are never trusted from the client or the token.** After verification the `sub` is looked up in the Users table;
role, centre and shelter come from that record. Self-registered users become `VOLUNTEER`; an NGO admin promotes them
(`PUT /users/{id}/role`, which requires a valid centre/shelter for manager roles). Role changes apply on the next request.
Disabled accounts (`PUT /users/{id}/active`) get `403`.

### Local development: demo auth (development only)
`DEMO_MODE=true` enables `POST /auth/demo-login {"user_id": "u_admin"}` which returns an HS256 token signed with a
random per-process secret, for **seeded fictional users only**. Safeguards: demo mode defaults to off; `Config` raises if
`APP_ENV=production` and `DEMO_MODE=true`; `build_deps` and the local server re-check; demo routes return `404` when disabled;
demo tokens fail Cognito verification and vice-versa; real (non-seed) accounts can never be issued demo tokens.

## 2. Conventions
- **Roles** (API names): `NGO_ADMIN`, `CENTRE_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`.
- **Pagination:** list endpoints take `?limit=1..100` (default 25) and `?cursor=`; response
  `{"items": [...], "limit": 25, "next_cursor": "..."|null}`.
- **Request limits:** body max 64 KB (`413`), `Content-Type: application/json` (`415`), JSON object only, **unknown fields are
  rejected with `422`** (prevents mass-assignment, e.g. sending `is_seed`, `role`, `qty_available`).
- **Idempotency:** `POST /reservations` requires header `Idempotency-Key` (8-100 chars). A retry returns the original result (`200`,
  `"replayed": true`); the same key with a different payload returns `409`.
- **Errors:** `{"error": {"code": "...", "message": "...", "details": {...}?}, "request_id": "..."}`. Codes:
  `validation_error` 422, `bad_request` 400, `unauthenticated`/`invalid_token`/`token_expired` 401, `forbidden` 403, `not_found` 404,
  `method_not_allowed` 405, `conflict` / `insufficient_stock` / `request_not_open` / `invalid_transition` / `idempotency_key_reused` /
  `concurrent_update` 409, `payload_too_large` 413, `unsupported_media_type` 415, `rate_limited` 429, `internal_error` 500,
  `service_unavailable` 503. Unexpected exceptions are logged with the `request_id` and answered generically.
- **Object-level access:** a record you may not see returns **404, not 403**, so ids cannot be probed. `403` means "visible, but your role cannot do this".
- Timestamps are UTC ISO-8601. Item `is_seed: true` marks fictional demo data.

## 3. Endpoint inventory
Role abbreviations: ADMIN = NGO_ADMIN, CENTRE = CENTRE_MANAGER, SHELTER = SHELTER_MANAGER, VOL = VOLUNTEER.
Roles are enforced twice: at the route gate and again inside the services (plus ownership checks).

| Method | Path | Who | Body fields |
|---|---|---|---|
| GET | `/health` | public | – |
| POST | `/auth/register` | public | email, name, password |
| POST | `/auth/confirm` | public | code, email |
| POST | `/auth/resend-confirmation` | public | email |
| POST | `/auth/forgot-password` | public | email |
| POST | `/auth/reset-password` | public | code, email, new_password |
| POST | `/auth/login` | public | email, password |
| POST | `/auth/refresh` | public | refresh_token |
| POST | `/auth/logout` | any signed-in | – |
| GET | `/auth/demo-users` | public (demo only) | – |
| POST | `/auth/demo-login` | public (demo only) | user_id |
| GET | `/me` | any signed-in | – |
| PUT | `/me` | any signed-in | name |
| GET | `/users` | ADMIN | – |
| POST | `/users` | ADMIN | centre_id, email, id, name, role, shelter_id |
| PUT | `/users/{id}/role` | ADMIN | centre_id, role, shelter_id |
| PUT | `/users/{id}/active` | ADMIN | active |
| GET | `/centres` | any signed-in | – |
| GET | `/centres/{id}` | any signed-in | – |
| GET | `/shelters` | any signed-in | – |
| GET | `/shelters/{id}` | any signed-in | – |
| POST | `/centres` | ADMIN | address, capacity, city, contact_name, contact_phone, lat, lng, name |
| POST | `/shelters` | ADMIN | address, capacity, city, contact_name, contact_phone, lat, lng, name |
| PUT | `/shelters/{id}` | ADMIN, SHELTER | address, capacity, city, contact_name, contact_phone, lat, lng, name |
| GET | `/donations` | ADMIN, CENTRE | – |
| POST | `/donations` | ADMIN, CENTRE | category, centre_id, condition, description, image_keys, quantity, size |
| GET | `/donations/{id}` | ADMIN, CENTRE | – |
| POST | `/donations/{id}/stock` | ADMIN, CENTRE | delta, reason |
| POST | `/donations/{id}/inspection` | ADMIN, CENTRE | outcome |
| POST | `/uploads/presign` | ADMIN, CENTRE | centre_id, content_type, filename, size_bytes |
| POST | `/uploads/{id}/verify` | ADMIN, CENTRE | – |
| GET | `/donations/{id}/images` | ADMIN, CENTRE | – |
| POST | `/donations/{id}/images` | ADMIN, CENTRE | image_keys |
| DELETE | `/donations/{id}/images/{image_id}` | ADMIN, CENTRE | – |
| GET | `/requests` | ADMIN, CENTRE, SHELTER, VOL | – |
| POST | `/requests` | ADMIN, SHELTER | category, notes, quantity, shelter_id, size, urgency |
| GET | `/requests/{id}` | ADMIN, CENTRE, SHELTER, VOL | – |
| PUT | `/requests/{id}` | ADMIN, SHELTER | notes, quantity, urgency |
| POST | `/requests/{id}/cancel` | ADMIN, SHELTER | – |
| POST | `/requests/{id}/approve` | ADMIN | – |
| POST | `/requests/{id}/reject` | ADMIN | – |
| GET | `/matching/requests/{id}` | ADMIN, SHELTER | – |
| GET | `/matching/donations/{id}` | ADMIN, CENTRE | – |
| GET | `/opportunities` | ADMIN, VOL | – |
| POST | `/reservations` | VOL | donation_id, idempotency_key, qty, request_id |
| GET | `/reservations` | ADMIN, CENTRE, SHELTER, VOL | – |
| GET | `/reservations/{id}` | ADMIN, CENTRE, SHELTER, VOL | – |
| POST | `/reservations/{id}/cancel` | ADMIN, VOL | reason |
| GET | `/deliveries` | any signed-in | – |
| GET | `/deliveries/{id}` | any signed-in | – |
| POST | `/deliveries/{id}/pickup` | ADMIN, VOL | – |
| POST | `/deliveries/{id}/transit` | ADMIN, VOL | – |
| POST | `/deliveries/{id}/deliver` | ADMIN, VOL | – |
| POST | `/deliveries/{id}/receipt` | ADMIN, SHELTER | note, received_qty |
| GET | `/admin/analytics` | ADMIN | – |
| GET | `/admin/audit-logs` | ADMIN | – |
| POST | `/admin/expire-reservations` | ADMIN | – |
| GET | `/notifications` | any signed-in | – |
| GET | `/notifications/preferences` | any signed-in | – |
| PUT | `/notifications/preferences` | any signed-in | email, events, in_app, phone, sms |
| POST | `/notifications/read-all` | any signed-in | – |
| GET | `/notifications/{id}` | any signed-in (own) | – |
| POST | `/notifications/{id}/read` | any signed-in (own) | – |

Total: **63 endpoints** (49 core + 3 Phase 6 Cognito recovery + 6 Phase 7 notifications + 5 Phase 8 image upload endpoints; plus local-dev-only `/uploads/local/{id}` `PUT`/`GET`)


Notes: `GET /centres|shelters` return location-only records except to ADMIN and the place's own manager (no contact details).
`GET /deliveries/{id}` includes pickup/drop-off contact details for the assigned volunteer, the two places' managers and admins.
`GET /requests` for CENTRE/VOL lists **open** requests only. `POST /admin/expire-reservations` is a manual trigger of the sweep that
EventBridge runs on a schedule (Phase 10).

## 4. Examples
Replace the token with one from `/auth/login` (production) or `/auth/demo-login` (local).

```bash
# Local demo login (development only)
curl -s -X POST localhost:3001/auth/demo-login -H 'Content-Type: application/json' -d '{"user_id":"u_vol0"}'
# -> {"access_token":"eyJ...","expires_in":28800,"token_type":"Bearer","user":{"id":"u_vol0","role":"VOLUNTEER",...}}

# Volunteer: browse pickup opportunities (best score first) - includes the score explanation
curl -s "localhost:3001/opportunities?limit=1" -H "Authorization: Bearer $TOKEN"
# -> {"items":[{"donation_id":"don_...","request_id":"req_...","suggested_qty":12,"score":78.06,"distance_km":7.74,
#     "factors":[{"name":"Urgency","raw":"medium","normalized":0.5,"weight":0.4,"points":20.0,"explanation":"medium request"}, ...],
#     "item":{"category":"blankets","size":null,"condition":"new"},
#     "centre":{"id":"ctr_...","name":"Demo Winter Care Depot",...},"shelter":{...}}],"limit":1,"next_cursor":"MQ=="}

# Volunteer: claim (atomic reservation). Safe to retry with the same Idempotency-Key.
curl -s -X POST localhost:3001/reservations -H "Authorization: Bearer $TOKEN" \
  -H "Idempotency-Key: 5f1c2a9e-claim-0001" -H 'Content-Type: application/json' \
  -d '{"donation_id":"don_...","request_id":"req_...","qty":12}'
# 201 -> {"replayed":false,"reservation":{"id":"res_...","status":"active","qty":12,"expires_at":"2026-12-17T13:56:53.391216Z"},
#         "delivery":{"id":"dlv_...","status":"reserved","distance_km":7.74}}      (retry: 200, "replayed": true)

# Volunteer: progress the delivery
curl -s -X POST localhost:3001/deliveries/dlv_.../pickup  -H "Authorization: Bearer $TOKEN"   # then /transit, /deliver

# Shelter manager: confirm what arrived (fewer than delivered => receipt_status "discrepancy")
curl -s -X POST localhost:3001/deliveries/dlv_.../receipt -H "Authorization: Bearer $SHELTER_TOKEN" \
  -H 'Content-Type: application/json' -d '{"received_qty":10,"note":"2 blankets missing"}'

# Centre manager: register stock (centre_id defaults to the manager's own centre)
curl -s -X POST localhost:3001/donations -H "Authorization: Bearer $CENTRE_TOKEN" -H 'Content-Type: application/json' \
  -d '{"category":"blankets","quantity":10,"condition":"new"}'

# Admin: analytics for real data only (all | real | seed)
curl -s "localhost:3001/admin/analytics?source=real" -H "Authorization: Bearer $ADMIN_TOKEN"
```
Error example (volunteer calling an admin route): `403`
`{"error":{"code":"forbidden","message":"You do not have permission to perform this action"},"request_id":"76f72cf9..."}`

Production registration: `POST /auth/register {"email","password","name"}` -> `202`; `POST /auth/confirm {"email","code"}`;
`POST /auth/login {"email","password"}` -> tokens; `POST /auth/refresh {"refresh_token"}`; `POST /auth/logout` (revokes via Cognito GlobalSignOut).

## 5. Analytics definitions (`GET /admin/analytics`)
All figures are computed from stored records on every call; nothing is estimated or fabricated.
`inventory.available` = available units of distributable stock; `awaiting_inspection` = held-back stock;
`volunteers.active_last_30_days` = volunteers with an in-flight delivery or one delivered in the last 30 days;
`shelters.served` = shelters with at least one delivered delivery; `requests.unfulfilled_demand` = sum of still-unreserved units on open requests;
`deliveries.completion_rate` = delivered / (delivered + cancelled + expired), `null` when no deliveries are closed yet;
`monthly` = units registered and units delivered per calendar month (last 12). `data_source` reports seeded vs real record counts, and
`?source=real|seed|all` filters every figure. Records derived from demo stock/requests (reservations, deliveries) inherit the demo flag.
