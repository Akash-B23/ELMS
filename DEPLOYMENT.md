# ELMS Deployment & Operations Guide

## 1. Environments

| Environment | Purpose | Storage | Email | Seeds |
| --- | --- | --- | --- | --- |
| `development` | Local dev & integration testing | Local `./uploads` | Mailpit / local SMTP | Dev org + demo accounts enabled |
| `staging` | Pre-prod QA, load & UAT | S3-compatible private bucket | Sandbox SMTP / SES | Anonymized test seed only |
| `production` | Live enterprise workload | S3-compatible private bucket (encrypted) | Amazon SES / Prod SMTP | **Never** run demo/default credentials |

## 2. Containerized Stack (`docker-compose.yml`)

Services:
- `postgres`: PostgreSQL 16 (persistent volume, healthcheck via `pg_isready`)
- `redis`: Redis 7 (AOF persistence for BullMQ queues)
- `api`: Node.js + Express backend (TypeScript compiled to `dist/`)
- `worker`: Dedicated BullMQ worker process (`dist/worker.js`)
- `web`: Nginx serving static Vite React build + reverse proxy `/api/v1` to `api`
- `mailpit` (dev profile only): Local SMTP sink + web UI
- `minio` (dev profile only): Local S3-compatible object store

## 3. Migrations & Rollback Safety

- **Development**: `npx prisma migrate dev`
- **Staging / Production**: `npx prisma migrate deploy` (non-interactive, forward-only).
- **Strict Rules**:
  - Never run `prisma migrate reset` or `prisma db push --accept-data-loss` in staging/production.
  - Breaking column removals must follow expand-and-contract across two releases.
  - Always take a verified PostgreSQL snapshot (`pg_dump` / RDS snapshot) before deploying schema migrations.
  - **Rollback**: Restore pre-deploy DB snapshot if schema incompatible, or roll back container image tags to previous immutable SHA.

## 4. Health Checks, Logging & Backups

- `GET /api/v1/health` — Liveness probe (process up).
- `GET /api/v1/health/ready` — Readiness probe (executes `SELECT 1` on PostgreSQL + `PING` on Redis).
- Structured JSON logs (Pino) with `requestId`, `organizationId`, `userId`, `durationMs` (redact passwords, tokens, MFA secrets).
- Automated daily encrypted PostgreSQL backups with point-in-time recovery (PITR) and quarterly restore drills.
