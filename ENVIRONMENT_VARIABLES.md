# ELMS Environment Variables

All environment variables are validated at startup with **Zod** (`apps/api/src/config/env.ts`). Missing required variables fail fast on boot.

## Backend (`apps/api/.env`)

| Variable | Required | Default (Dev) | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development` \| `staging` \| `production` \| `test` |
| `PORT` | Yes | `4000` | Express HTTP port |
| `APP_URL` | Yes | `http://localhost:5173` | Frontend origin (CORS & email links) |
| `API_URL` | Yes | `http://localhost:4000` | Backend public base URL |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string (`postgresql://...`) |
| `REDIS_URL` | Yes | `redis://localhost:6379` | Redis connection string for BullMQ & rate limits |
| `JWT_ACCESS_SECRET` | Yes | — | Min 32-char random secret for access JWTs |
| `JWT_REFRESH_SECRET` | Yes | — | Min 32-char random secret for refresh tokens |
| `JWT_ACCESS_TTL` | No | `15m` | Access token lifetime |
| `JWT_REFRESH_TTL` | No | `7d` | Refresh token lifetime |
| `COOKIE_SECRET` | Yes | — | Secret for signed cookies & CSRF tokens |
| `ENCRYPTION_KEY` | Yes | — | 32-byte hex key for MFA secrets & integration configs |
| `PASSWORD_HASH_ALGO` | No | `argon2id` | `argon2id` \| `bcrypt` |
| `STORAGE_DRIVER` | Yes | `local` | `local` (dev only) \| `s3` (staging/prod) |
| `LOCAL_UPLOAD_DIR` | No | `./uploads` | Local upload directory when `STORAGE_DRIVER=local` |
| `S3_ENDPOINT` | If `s3` | — | S3 or MinIO endpoint URL |
| `S3_BUCKET` | If `s3` | — | Private bucket name |
| `S3_REGION` | If `s3` | `us-east-1` | Bucket region |
| `S3_ACCESS_KEY_ID` | If `s3` | — | S3 access key |
| `S3_SECRET_ACCESS_KEY` | If `s3` | — | S3 secret key |
| `SMTP_HOST` | Yes | `localhost` | SMTP server host |
| `SMTP_PORT` | Yes | `1025` | SMTP server port |
| `SMTP_SECURE` | No | `false` | `true` for TLS (465) |
| `SMTP_USER` | No | — | SMTP username |
| `SMTP_PASS` | No | — | SMTP password |
| `SMTP_FROM_NAME` | No | `ELMS Notifications` | Default sender display name |
| `SMTP_FROM_EMAIL` | Yes | `noreply@elms.local` | Default sender email |
| `MULTI_ORG_ENABLED` | No | `true` | Enable multi-organization isolation/admin |
| `ALLOW_DEV_SEED` | No | `false` | Must be `false` in production |

## Frontend (`apps/web/.env`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | Yes | `http://localhost:4000/api/v1` | REST API base URL |
| `VITE_APP_NAME` | No | `ELMS` | Application display title |
