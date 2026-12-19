# infra

AWS SAM infrastructure template ([template.yaml](template.yaml)) for BlanketRun Phase 6+.

**Status:** Template prepared; **nothing has been deployed to AWS and no AWS resources exist yet.**

## Resources defined in `template.yaml`

- **Amazon Cognito:** `BlanketRunUserPool` (email login, email verification, password recovery) and `BlanketRunAppClient` (`GenerateSecret: false`, `USER_PASSWORD_AUTH`, `REFRESH_TOKEN_AUTH`, `PreventUserExistenceErrors: ENABLED`).
- **Amazon DynamoDB:** All 11 tables defined in `backend/src/repositories/schema.py` (`PAY_PER_REQUEST`, GSIs, Point-in-Time Recovery, and `ttl` enabled on `idempotency`).
- **Amazon S3:** Private `UploadsBucket` with public access blocked, AES-256 encryption, CORS for `CorsAllowedOrigins`, and `s3:PutObject`/`GetObject`/`DeleteObject` scoped to `donations/*`.
- **API Gateway & Lambda:** `BlanketRunApi` + `BlanketRunApiFunction` (`src.handlers.api.lambda_handler`) with `APP_ENV=production`, `DEMO_MODE=false`, `STORE_BACKEND=dynamodb`, and a 15-minute EventBridge schedule for reservation expiry.

## Local DynamoDB Verification (Optional)

To test `DynamoStore` against a local DynamoDB endpoint without touching AWS:

```powershell
cd backend
.\.venv\Scripts\python.exe scripts\init_dynamodb.py --endpoint http://localhost:8000 --prefix blanketrun-dev
```
