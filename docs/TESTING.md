# Testing

```bash
cd backend
pip install -r requirements-dev.txt
python3 -m pytest                 # everything
python3 -m pytest tests/unit      # fast, no store needed
python3 -m pytest --cov=src --cov-report=term-missing
```

- `tests/unit` – Haversine, validation, config, matching scores/eligibility, delivery state machine,
  DynamoDB retry/expression building (scripted fake client), errors, factory.
- `tests/integration` – every service scenario runs **twice**, against `MemoryStore` and against DynamoDB
  (moto), so both stores are proven to behave identically: store contract, inventory, requests, reservations,
  cancellation/expiry, delivery workflow, seed data.
- `tests/unit/test_jwt.py`, `test_cognito_idp.py` – valid/expired/forged tokens, `alg=none` and HS256 key confusion, wrong
  issuer/client/token type, tampering, JWKS outage and rotation, Cognito error mapping.
- `tests/api/` – the HTTP layer through the same dispatcher Lambda uses: role matrix over every guarded route, cross-user (IDOR)
  access, mass-assignment, body/pagination limits, safe errors, demo-mode guards, Cognito-mode provisioning, the full hackathon
  workflow, 10 simultaneous HTTP claims, analytics real-vs-seed, Lambda entry point and a real-socket test of the local server.
- `tests/integration/test_concurrency.py` – 10 barrier-synchronised volunteers race for the same stock
  (all-10-blankets, partial claims, request over-fill, duplicate idempotency key, concurrent cancel,
  expiry-vs-pickup, concurrent delivery confirmation). `assert_invariants()` checks stock conservation after each.

**Honest caveat about the DynamoDB concurrency tests.** moto is not thread-safe and does not model DynamoDB's
server-side transaction serialisation, so the moto client is wrapped to run one call at a time
(`SerializedClient` in `conftest.py`). Those runs verify *our* conditional logic against the DynamoDB API surface;
the memory-store runs are genuinely concurrent. The retry path for real `TransactionConflict` cancellations is
covered separately with a scripted client. A load test against a real DynamoDB table (after you approve
deploying one) is the final proof and is listed for Phase 11.
