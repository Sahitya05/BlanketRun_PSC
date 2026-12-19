# BlanketRun Notification System (Phase 7)

## Architecture Overview

The notification system separates domain event orchestration from delivery channels so business logic (`src/services/notifications.py`) remains completely independent of AWS SDKs:

- **Models & Enums:** `Notification` (`src/models/entities.py`), `NotificationEvent`, `NotificationChannel`, and `NotificationDeliveryStatus` (`src/models/enums.py`).
- **Repository:** `NotificationRepository` (`src/repositories/notifications.py`) built on the shared `Store` interface (`MemoryStore` locally, `DynamoStore` in AWS) using the `notifications` table (`user_id-index` GSI).
- **Templates & Sanitization:** `src/notifications/templates.py` renders deterministic titles, email subjects, messages, and 160-character SMS texts for all 12 events while scrubbing sensitive keys (`access_token`, `password`, `idempotency_key`, JWT strings).
- **Providers & Retry Dispatcher:** `src/notifications/providers.py` defines `EmailProvider`, `SmsProvider`, `LocalOutboxProvider`, and `RetryDispatcher` (exponential backoff for `TransientProviderError`, fail-fast for `PermanentProviderError`).
- **AWS Adapters:** `src/notifications/aws_adapters.py` implements `SesEmailProvider` and `SnsSmsProvider` using `boto3` and Lambda IAM execution roles (no embedded AWS keys).

## Event-to-Recipient Mapping

| Event | Trigger | Recipients |
|---|---|---|
| `new_shelter_request` | `POST /requests` | `NGO_ADMIN`s + owning `SHELTER_MANAGER`s |
| `new_donation` | `POST /donations` | `NGO_ADMIN`s + owning `CENTRE_MANAGER`s |
| `matching_donation_found` | Eligible match on donation registration, inspection approval, request creation, or request approval | Matched `CENTRE_MANAGER`s + matched `SHELTER_MANAGER`s |
| `reservation_claimed` | `POST /reservations` | Claiming `VOLUNTEER`, `CENTRE_MANAGER`s, `SHELTER_MANAGER`s, `NGO_ADMIN`s |
| `reservation_cancelled` | `POST /reservations/{id}/cancel` | Assigned `VOLUNTEER`, `CENTRE_MANAGER`s, `SHELTER_MANAGER`s, `NGO_ADMIN`s |
| `reservation_expired` | Expiry sweep (`expire_due`) | Assigned `VOLUNTEER`, `CENTRE_MANAGER`s, `SHELTER_MANAGER`s, `NGO_ADMIN`s |
| `pickup_confirmed` | `POST /deliveries/{id}/pickup` | `VOLUNTEER`, `CENTRE_MANAGER`s, `SHELTER_MANAGER`s, `NGO_ADMIN`s |
| `delivery_in_transit` | `POST /deliveries/{id}/transit` | `SHELTER_MANAGER`s, `NGO_ADMIN`s |
| `delivery_completed` | `POST /deliveries/{id}/deliver` | `SHELTER_MANAGER`s, `CENTRE_MANAGER`s, `VOLUNTEER`, `NGO_ADMIN`s |
| `receipt_confirmed` | `POST /deliveries/{id}/receipt` (exact qty) | `VOLUNTEER`, `CENTRE_MANAGER`s, `NGO_ADMIN`s |
| `delivery_discrepancy` | `POST /deliveries/{id}/receipt` (mismatch) | `VOLUNTEER`, `CENTRE_MANAGER`s, `NGO_ADMIN`s |
| `account_confirmed` | `POST /auth/confirm` or first Cognito `/me` provisioning | Confirmed user (mandatory; cannot be opted out) |

## Failure, Idempotency & Retry Behavior

1. **Idempotent Creation:** Notification IDs are deterministically hashed from `dedupe_key` and `user_id` (`ntf_<sha256[:24]>`). `NotificationRepository.create_idempotent` uses `Put(..., if_absent=True)`. If a duplicate event arrives, `created=False` is returned and **email/SMS dispatch is skipped**, preventing duplicate alerts.
2. **Core Transaction Isolation:** Core inventory, reservation, and delivery transactions commit first. Notification errors are caught, logged without tokens or PII, and recorded as `delivery_status: "failed"` on the notification record.
3. **Retry Policy:** `RetryDispatcher` retries `TransientProviderError` (e.g., SES/SNS throttling or 5xx) up to `NOTIFICATION_MAX_RETRIES` (default `3`) with bounded exponential backoff. `PermanentProviderError` (invalid email/phone or rejected request) fails immediately without wasting retries.

## Local Testing Configuration

In local development and tests (`NOTIFICATION_PROVIDER=local`, default):
- `LocalOutboxProvider` records email and SMS messages in memory without touching AWS.
- Demo accounts ending in `.invalid` are automatically skipped for external email dispatch.
- Run backend tests: `python -m pytest` (never sends real emails or SMS).

## Future AWS Production Requirements (Not Yet Deployed)

- **Amazon SES:** Verify sender domain/address (`SES_SENDER_EMAIL`), request production SES access to leave sandbox mode, and configure bounce/complaint handling.
- **Amazon SNS:** Configure SMS spending limits, origination identity / sender ID (for India DLT registration in `ap-south-1` if sending transactional SMS), and optional `SNS_TOPIC_ARN`.
- **IAM Permissions (Lambda Execution Role):** Add `ses:SendEmail` (scoped to verified sender identity) and `sns:Publish` (scoped to SMS / configured topic) when `NOTIFICATION_PROVIDER=aws`.
