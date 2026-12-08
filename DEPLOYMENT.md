# ELMS Deployment & Operations Guide

## 1. Environments

| Environment | Purpose | Storage | Email | Seeds |
| --- | --- | --- | --- | --- |
| `development` | Local dev & integration testing | Local `./uploads` | Mailpit / local SMTP | Dev org + demo accounts enabled |
| `staging` | Pre-prod QA, load & UAT | S3-compatible private bucket | Sandbox SMTP / SES | Anonymized test seed only |
| `production` | Live enterprise workload | S3-compatible private bucket (encrypted) | Amazon SES / Prod SMTP | **Never** run demo/default credentials |

## 2. Containerized Stack (`docker-compose.yml` & `docker-compose.prod.yml`)

Files:
- [apps/api/Dockerfile](apps/api/Dockerfile) (multi-stage non-root build with `api` default target and `worker` target)
- [apps/web/Dockerfile](apps/web/Dockerfile) + [nginx/nginx.conf](nginx/nginx.conf) (multi-stage Vite build served by Nginx with `/api/v1/` reverse proxy and security headers)
- [render.yaml](render.yaml) (2-account free-tier Blueprint for **Render** + **Neon** PostgreSQL)
- [.github/workflows/ci.yml](.github/workflows/ci.yml) (automated typecheck, build, unit/integration, Playwright E2E, and Docker image build verification)

Services:
- `postgres`: PostgreSQL 16 (persistent volume, healthcheck via `pg_isready`)
- `redis`: Redis 7 (AOF persistence for BullMQ queues)
- `api`: Node.js + Express backend (TypeScript compiled to `dist/`)
- `worker`: Dedicated BullMQ worker process (`dist/worker.js`)
- `web`: Nginx serving static Vite React build + reverse proxy `/api/v1` to `api`
- `mailpit` (dev profile only): Local SMTP sink + web UI
- `minio` (dev profile only): Local S3-compatible object store

## 3. Production Bootstrap & Pre-Flight Setup

1. Generate cryptographic secrets from [.env.production.example](.env.production.example):
   ```bash
   node scripts/generate-prod-env.mjs
   ```
2. Provision and verify the private S3 bucket:
   ```bash
   node scripts/init-s3-bucket.mjs --verify
   ```
3. Run forward-only database migrations and bootstrap your initial organization + Super Admin (never run `db:seed` in production):
   ```bash
   pnpm --filter @elms/api db:migrate:deploy
   BOOTSTRAP_ORG_NAME="Acme Corp" \
   BOOTSTRAP_ORG_SLUG="acme-corp" \
   BOOTSTRAP_ORG_CODE="ACME" \
   BOOTSTRAP_ORG_TIMEZONE="America/New_York" \
   BOOTSTRAP_ADMIN_EMAIL="admin@acme.com" \
   BOOTSTRAP_ADMIN_NAME="Primary Admin" \
   BOOTSTRAP_ADMIN_PASSWORD="<strong-12+-char-password>" \
   pnpm --filter @elms/api db:bootstrap:prod
   ```
4. For TLS termination inside Nginx, mount `fullchain.pem` and `privkey.pem` at `/etc/nginx/certs/` and use [nginx/nginx.tls.conf](nginx/nginx.tls.conf).

## 4. Migrations & Rollback Safety

- **Development**: `npx prisma migrate dev`
- **Staging / Production**: `npx prisma migrate deploy` (non-interactive, forward-only).
- **Strict Rules**:
  - Never run `prisma migrate reset` or `prisma db push --accept-data-loss` in staging/production.
  - Breaking column removals must follow expand-and-contract across two releases.
  - Always take a verified PostgreSQL snapshot (`pg_dump` / RDS snapshot) before deploying schema migrations.
  - **Rollback**: Restore pre-deploy DB snapshot if schema incompatible, or roll back container image tags to previous immutable SHA.

## 5. Health Checks, Logging & Backups

- `GET /api/v1/health` — Liveness probe (process up).
- `GET /api/v1/health/ready` — Readiness probe (executes `SELECT 1` on PostgreSQL + `PING` on Redis).
- Structured JSON logs (Pino) with `requestId`, `organizationId`, `userId`, `durationMs` (redact passwords, tokens, MFA secrets).
- Automated daily encrypted PostgreSQL backups with point-in-time recovery (PITR) and quarterly restore drills using [scripts/backup-db.sh](scripts/backup-db.sh) and [scripts/restore-db.sh](scripts/restore-db.sh).
