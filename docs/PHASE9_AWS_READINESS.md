# BlanketRun Phase 9: AWS Production Integration Readiness (`ap-south-1`)

> **Status:** Phase 9B Local Deployment Preparation Complete — **no AWS resources have been created or deployed** (`sam validate --lint` and `sam build --use-container` verified).
> **Baseline Commit:** `c4e33eb` (`origin/main`)
> **Target Region:** `ap-south-1` (Asia Pacific — Mumbai)
> **Account Guardrails:** $100 AWS credits (expiring September 22, 2027), $10/month budget with 50%, 80%, and 100% actual-cost alerts.

---

## 1. Target AWS Architecture

```text
Browser (React SPA: VITE_API_BASE_URL, VITE_DEMO_MODE=false)
  │
  ├── HTTPS REST + Bearer JWT ──▶ Amazon API Gateway (REST API, Stage: dev/staging/prod)
  │                                      │
  │                                      ▼
  │                               AWS Lambda (BlanketRunApiFunction, python3.12, x86_64)
  │                                ├── Auth Proxy & Verify ──▶ Amazon Cognito (User Pool + App Client)
  │                                ├── Transactional State ──▶ Amazon DynamoDB (11 Pay-Per-Request Tables)
  │                                ├── Presigned URLs      ──▶ Amazon S3 (Private UploadsBucket, SSE-S3)
  │                                ├── Email / SMS Alerts  ──▶ Amazon SES & SNS (IAM Role)
  │                                └── Logs                ──▶ Amazon CloudWatch Logs
  │
  ├── Direct Binary PUT / GET ──▶ Amazon S3 (UploadsBucket via 300s SigV4 Presigned URL)
  │
  └── Amazon EventBridge (rate(15 minutes)) ──▶ BlanketRunApiFunction (reservations.expire_due)
```

---

## 2. Service Readiness Audit Summary

| Component | Current Implementation Status | Gaps & Pre-Deployment Actions Needed |
| :--- | :--- | :--- |
| **Amazon Cognito** | `BlanketRunUserPool` & `BlanketRunAppClient` (`GenerateSecret: false`, `USER_PASSWORD_AUTH`, `REFRESH_TOKEN_AUTH`) defined in `infra/template.yaml`; `CognitoIdp` & RS256 JWKS `CognitoVerifier` implemented in `backend/src/auth/`. | First `NGO_ADMIN` account must be bootstrapped after stack deployment because `SELF_REGISTRATION=true` only provisions `VOLUNTEER` profiles. |
| **Amazon DynamoDB** | All 11 tables + GSIs + PITR + TTL (`idempotency`) match `backend/src/repositories/schema.py`; `DynamoStore` uses `TransactWriteItems`; `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain` added in Phase 9B. | `analytics`, `matching`, and `places` still rely on bounded table `Scan` (acceptable at small scale). |
| **Amazon S3** | `UploadsBucket` enforces all 4 `PublicAccessBlockConfiguration` flags, `AES256` SSE, origin-scoped CORS, 1-day multipart abort, and `DeletionPolicy`/`UpdateReplacePolicy: Retain`; `S3StorageProvider` generates 300s SigV4 virtual-hosted presigned URLs. | Override `CorsAllowedOrigins` to match exact frontend URL(s). Non-empty retained buckets will persist on stack delete unless emptied manually. |
| **AWS Lambda** | `BlanketRunApiFunction` (`python3.12`, 256 MB, 15s timeout) wires `src.handlers.api.lambda_handler` + 15-min EventBridge expiry trigger; `Metadata: BuildMethod: makefile` (`backend/Makefile`) produces a 34.73 MB clean artifact (`src/`, `requirements.txt`, and Linux `x86_64` `.so` wheels only). | Keep Lambda **outside VPC** to avoid ~$32+/mo NAT Gateway fees. |
| **API Gateway** | `BlanketRunApi` REST proxy (`/{proxy+}`, `/`) with throttling `50 req/s` rate, `100` burst. Dynamic CORS headers and `OPTIONS` preflight handled by `backend/src/api/app.py`. | Replace `CorsAllowedOrigins` default (`https://app.blanketrun.example`). No binary media-type config is needed because `STORAGE_BACKEND=s3` serves images directly via S3 presigned URLs. |
| **IAM Permissions** | Lambda policy grants DynamoDB CRUD/Query/Scan on `blanketrun-${EnvironmentName}-*`, S3 `PutObject`/`GetObject`/`DeleteObject` strictly on `${UploadsBucket.Arn}/donations/*`, conditional `ses:SendEmail`, and conditional regional `sns:Publish`. | Narrow `Condition` / SNS usage until India DLT SMS registration is explicitly needed; keep deployment IAM user/role scoped cleanly during setup. |
| **CloudWatch** | `BlanketRunApiLogGroup` configured with `RetentionInDays: 14` (`DependsOn` on Lambda) and `BlanketRunApiErrorsAlarm` (`Errors >= 5` over 300s). | Optionally wire an SNS alarm notification target once verified email alerts are enabled. |
| **SES / SNS Notifications** | `SesEmailProvider` and `SnsSmsProvider` implemented cleanly using IAM roles; `NOTIFICATION_PROVIDER` defaults safely to `local` in `template.yaml`. | New AWS accounts start in **Amazon SES Sandbox** and **SNS SMS Sandbox**. Leave `NotificationProvider=local` for initial smoke tests, then verify a sender address for `ses` (`NotificationProvider=aws`); keep SMS off in India (`ap-south-1`) unless DLT sender registration is completed. |

---

## 3. Environment & Tooling Prerequisites

### Local Build & Deployment Tools Missing Today
Checked on local workstation:
- `aws` CLI is **not installed** yet.
- `sam` CLI is **not installed** yet.
- Building `PyJWT[crypto]` (`cryptography` native wheel) for `python3.12` (`x86_64`) from Windows requires **Docker Desktop** with `sam build --use-container` (or Linux/WSL2 `sam build`).

### Production Environment Variables Matrix

| Variable | Local Development (`.env`) | AWS Production (`infra/template.yaml`) | Notes |
| :--- | :--- | :--- | :--- |
| `APP_ENV` | `development` | `production` | Hard-blocks `DEMO_MODE`, `/uploads/local/*`, `local_server.py`, and `seed_local.py`. |
| `DEMO_MODE` | `true` | `false` | `Config` & `build_deps` fail closed if `production` + `true`. |
| `STORE_BACKEND` | `memory` | `dynamodb` | Uses `TABLE_PREFIX=blanketrun-${EnvironmentName}`. |
| `STORAGE_BACKEND` | `local` | `s3` | Automatically defaults to `s3` if `UPLOAD_BUCKET` is set. |
| `UPLOAD_BUCKET` | *(empty)* | `!Ref UploadsBucket` | Required when `STORAGE_BACKEND=s3`. |
| `COGNITO_USER_POOL_ID` | *(empty)* | `!Ref BlanketRunUserPool` | Output from Cognito stack resource. |
| `COGNITO_APP_CLIENT_ID` | *(empty)* | `!Ref BlanketRunAppClient` | Public client (no client secret). |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | `!Ref CorsAllowedOrigins` | **Must** be updated from `https://app.blanketrun.example`. |
| `NOTIFICATION_PROVIDER` | `local` | `local` initially, then `aws` | Needs verified `SesSenderEmail` before switching to `aws`. |
| `VITE_API_BASE_URL` | `http://localhost:3001` | Stack `ApiBaseUrl` output | Baked into Vite bundle at build time (`npm run build`). |
| `VITE_DEMO_MODE` | `true` | `false` | `env.ts` also blocks demo UI automatically in Vite prod builds. |

---

## 4. Conflicts Between Local Development & Production Configuration

1. **Auto-selection of S3 when `UPLOAD_BUCKET` is exported locally:** `Config.from_env()` evaluates `e.get("STORAGE_BACKEND") or ("s3" if e.get("UPLOAD_BUCKET") else "local")`. If a developer exports `UPLOAD_BUCKET` in their shell without setting `STORAGE_BACKEND=local`, local runs attempt S3 calls.
2. **Demo vs Cognito Role Provisioning:** Local mode relies on `seed_local.py` (which refuses `APP_ENV=production`). Production has no pre-seeded users; self-registration creates `VOLUNTEER` accounts only, requiring an explicit admin bootstrap step.
3. **CORS Origin Mismatch During Transition:** Running the React frontend locally (`http://localhost:5173`) against a newly deployed AWS `dev` API requires temporarily setting `CorsAllowedOrigins=http://localhost:5173` (or both dev + hosted origins) in the SAM parameter.
4. **Windows `.venv` Binary Incompatibility with Lambda:** `backend/.venv` contains Windows packages (notably `cryptography`), which must be excluded via `.samignore` during `sam build` so SAM fetches Linux `x86_64` wheels cleanly.

---

## 5. Estimated Monthly AWS Costs (`ap-south-1`, Small Dev/Demo Workload)

Assumptions: ~5,000–25,000 API requests/month, EventBridge 15-min trigger (~2,880 invocations/month), <50 users, <100 MB DynamoDB storage, <500 MB S3 images, Lambda outside VPC, `NotificationProvider=local` or low-volume SES email tests:

| Service | Pricing / Free Tier Context (`ap-south-1`) | Estimated Dev Monthly Cost |
| :--- | :--- | :--- |
| **Amazon Cognito** | First 10,000 MAUs/mo free on Essentials tier | **$0.00** |
| **AWS Lambda** | 1M requests + 400,000 GB-sec/mo free tier (~3k–25k req @ 256MB well within free tier) | **$0.00** |
| **Amazon API Gateway (REST)** | 1M calls/mo free first 12 months; ~$3.50/1M calls thereafter | **$0.00 – $0.09** |
| **Amazon DynamoDB (On-Demand)** | 25 GB free storage (region free-tier); ~$1.25/1M writes, ~$0.25/1M reads; PITR ~$0.20/GB-mo | **$0.05 – $0.30** |
| **Amazon S3 (`UploadsBucket`)** | ~$0.025/GB storage + ~$0.005/1k PUTs | **$0.01 – $0.05** |
| **CloudWatch Logs** | 5 GB/mo free ingestion & storage (with 14–30 day retention) | **$0.00 – $0.25** |
| **Amazon SES / SNS** | SES sandbox minimal emails <$0.05; SNS SMS disabled or sandboxed | **$0.00 – $0.10** |
| **Total Estimated Monthly Spend** | Safely inside **$10/month budget** and **$100 credits** | **~$0.10 – $0.80 / month** |

> **Cost Spike Warning:** Never attach `BlanketRunApiFunction` to a VPC with a NAT Gateway (~$32–$40+/mo base charge), and ensure CloudWatch log retention is bounded (`RetentionInDays: 14` or `30`).

---

## 6. Security, Operational & Rollback Risks

- **SAM Packaging Bloating / Binary Crash:** Missing `backend/.samignore` risks packaging `.venv/` and `.local-db.json` or uploading Windows native extensions to Linux Lambda.
- **Stack Rollback / Deletion Failures & Data Loss:** S3 rejects CloudFormation `DeleteBucket` if any objects remain in `UploadsBucket`; DynamoDB tables default to `DeletionPolicy: Delete` unless `Retain` is configured for production data.
- **SES / SNS Delivery Blocks:** In AWS sandboxes, unverified recipient emails (SES) or unregistered India DLT SMS routes (SNS) raise `ClientError` mapped to `PermanentProviderError`—users still receive in-app notifications safely, and `local` provider mode avoids external delivery errors during initial bring-up.
- **Unlimited CloudWatch Log Retention:** Default AWS behavior retains logs forever unless a `LogGroup` with `RetentionInDays` is declared.
- **Throttling & Abuse Exposure:** Public `/auth/*` endpoints rely on Cognito's built-in rate limiting and API Gateway stage throttling (`50 req/s`, `100` burst); no WAF is configured (appropriate for cost-capped dev/hackathon workloads, consider AWS WAF for heavy public traffic).

---

## 7. Recommended Safe Implementation Sequence (Phases 9B → 9E)

Do **not** deploy directly to `prod` in one step. Execute in guarded stages with explicit verification gates:

1. **Phase 9B — Pre-Deployment Template & Packaging Hardening (Local Only, Zero AWS Spend):**
   - [x] Added `backend/Makefile` (`Metadata: BuildMethod: makefile`) and `backend/.samignore` so `sam build --use-container` packages only `backend/src/`, `requirements.txt`, and compiled Linux `x86_64` runtime wheels (`cryptography` / `cffi` `.so`), excluding `.venv/`, `tests/`, `scripts/`, `__pycache__/`, `.pytest_cache/`, `.coverage`, `.local-db.json`, `.local-uploads/`, `pytest.ini`, and `requirements-dev.txt`.
   - [x] Hardened `infra/template.yaml` with `BlanketRunApiLogGroup` (`RetentionInDays: 14`), `BlanketRunApiErrorsAlarm` (`AWS/Lambda` `Errors >= 5` over 300s), and `DeletionPolicy: Retain` + `UpdateReplacePolicy: Retain` on all 11 DynamoDB tables and `UploadsBucket`.
   - [x] Installed AWS CLI, SAM CLI, and Docker Desktop; verified `sam validate --lint`, `sam build --use-container` (`34.73 MB`, `2,265` files), and read-only audit of `infra/.aws-sam/build/BlanketRunApiFunction/`.
2. **Phase 9C — Deploy `dev` Stack (`blanketrun-dev`, `NotificationProvider=local`) & Bootstrap Admin:**
   - Run `sam deploy` targeting `EnvironmentName=dev`, `CorsAllowedOrigins=http://localhost:5173`, `NotificationProvider=local`.
   - Capture stack outputs (`ApiBaseUrl`, `CognitoUserPoolId`, `CognitoAppClientId`, `UploadsBucketName`).
   - Run `python backend/scripts/init_dynamodb.py --verify-only` (against AWS DynamoDB endpoint) to confirm all 11 tables and GSIs are active.
   - Bootstrap the first `NGO_ADMIN` user in Cognito + `blanketrun-dev-users`, confirm demo endpoints `/auth/demo-users` & `/uploads/local/*` return `404`, and verify auth, donation registration, S3 presigned image upload/verify/download, shelter requests, matching, reservation claims, and deliveries end-to-end.
3. **Phase 9D — Configure Frontend Production Build & Optional SES Verification:**
   - Build frontend with `VITE_API_BASE_URL=<ApiBaseUrl>` and `VITE_DEMO_MODE=false`.
   - Host frontend cleanly (e.g., S3 + CloudFront or static host) and update `CorsAllowedOrigins` on the stack to the HTTPS frontend origin.
   - Optionally verify a sender email in Amazon SES (`ap-south-1`), set `NotificationProvider=aws` + `SesSenderEmail`, and test notification delivery to verified sandbox emails while keeping SMS off or sandboxed.
4. **Phase 9E — Cost Check, Monitoring & Rollback Verification:**
   - Confirm AWS Billing/Budgets dashboard shows projected spend << $10/month and no unexpected VPC/NAT charges.
   - Add CloudWatch alarm on Lambda `Errors` >= 5 in 5 minutes (optional SNS email alert).
   - Document rollback procedure (`sam deploy` previous artifact, PITR point-in-time table restore, and safe stack teardown ordering after emptying `UploadsBucket`).

---

## 8. Pre-Deployment & Post-Deployment Verification Checklist

- [ ] `aws` CLI, `sam` CLI, and Docker (`x86_64` container build) available and authenticated to the target AWS account (`ap-south-1`).
- [ ] AWS Budget alert ($10/mo at 50%/80%/100%) confirmed active; no VPC/NAT Gateway attached to Lambda.
- [x] `backend/Makefile` (`BuildMethod: makefile`) configured and `sam validate --lint` + `sam build --use-container` verified cleanly (`34.73 MB` clean Linux `x86_64` Lambda artifact).
- [x] `AWS::Logs::LogGroup` (`RetentionInDays: 14`) and `BlanketRunApiErrorsAlarm` added in `infra/template.yaml`.
- [x] `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain` added to all 11 DynamoDB tables and `UploadsBucket`.
- [ ] `dev` stack deployed with `DEMO_MODE=false`, `APP_ENV=production`, `STORAGE_BACKEND=s3`, and exact `CorsAllowedOrigins`.
- [ ] `GET /auth/demo-users` and `PUT /uploads/local/*` return `404` on deployed API Gateway URL.
- [ ] First `NGO_ADMIN` bootstrapped in Cognito + DynamoDB `users` table; centre/shelter managers provisioned cleanly.
- [ ] End-to-end smoke test passing: Cognito sign-up/confirm/login -> S3 presign/upload/verify/display/delete -> matching -> reservation `Idempotency-Key` claim -> delivery lifecycle -> receipt.
- [ ] Post-deploy AWS Cost Explorer / Budget check confirms daily spend near $0/day.
