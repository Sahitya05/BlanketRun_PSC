# BlanketRun Donation Image Uploads (Phase 8)

## Security & Flow

1. **Presign (`POST /uploads/presign`):** `NGO_ADMIN` or owning `CENTRE_MANAGER` requests an upload URL with `{ centre_id?, filename, content_type, size_bytes }`.
   - Allowed MIME types: `image/jpeg`, `image/png`, `image/webp`.
   - Allowed size: `1` byte to `5 MB` (`MAX_IMAGE_BYTES=5242880`).
   - Creates a `pending` `ImageMetadata` record in the `images` table scoped to `centre_id`, under key `donations/{centre_id}/{image_id}.{ext}`.
2. **Direct Binary Upload (`PUT upload_url`):**
   - **AWS (`STORAGE_BACKEND=s3`):** Uploads directly to the private S3 bucket (`UploadsBucket`) using a 5-minute S3 presigned `PUT` URL locked to `ContentType` and `ContentLength`. No `Authorization` header is sent to S3.
   - **Local Dev (`STORAGE_BACKEND=local`):** Uploads to HMAC-SHA256 signed `PUT /uploads/local/{image_id}?op=put&exp=...&sig=...` backed by `backend/.local-uploads/` (disabled with `404` in production or S3 mode).
3. **Server-Side Content Verification (`POST /uploads/{id}/verify`):**
   - Reads the uploaded bytes and validates magic bytes, structural headers, and positive image dimensions (`width × height`) in pure Python (`src/storage/image_validation.py`) without native dependencies.
   - Rejects spoofed or corrupted files (`422`), deletes the object from S3/local storage, and marks metadata `rejected`.
   - Marks valid images `verified` with `sha256`, `verified_size_bytes`, `width`, and `height`.
4. **Donation Attachment & Download (`POST /donations`, `POST /donations/{id}/images`, `GET /donations/{id}/images`, `DELETE /donations/{id}/images/{image_id}`):**
   - Up to 5 verified images per donation.
   - Cross-centre `image_keys` or unverified/pending keys are rejected.
   - `GET /donations/{id}/images` returns short-lived (5-minute) presigned download URLs (`ResponseContentDisposition=inline`) only to `NGO_ADMIN` and the owning `CENTRE_MANAGER` (`404` otherwise).

## AWS S3 & IAM Configuration ([template.yaml](../infra/template.yaml))

- `UploadsBucket`: Private bucket (`BlockPublicAcls`, `BlockPublicPolicy`, `IgnorePublicAcls`, `RestrictPublicBuckets` all `true`), AES-256 encryption, CORS restricted to `CorsAllowedOrigins` (`GET`, `PUT`), 1-day abort-multipart lifecycle rule.
- Lambda IAM policy grants `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` scoped strictly to `${UploadsBucket.Arn}/donations/*`.
