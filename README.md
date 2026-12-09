# Enterprise Leave Management System (ELMS)

A secure, multi-tenant, policy-driven **Enterprise Leave Management System** built in **8 incremental phases** with **React, TypeScript, Node.js, Express, and PostgreSQL**.

> **Status**: All 8 Phases Complete & Production-Ready (Foundation, Configuration, Leave & Ledger Engine, Approval Workflow Engine, Employee Experience & Notification Engine, HR Administration, Reporting & Analytics, and Security/Deployment Hardening).

## Tech Stack

- **Frontend (`apps/web`)**: React, TypeScript, Vite, Tailwind CSS, shadcn/ui, React Hook Form, Zod, TanStack Query, Recharts
- **Backend (`apps/api`)**: Node.js, Express, TypeScript, Prisma ORM, Zod, OpenAPI/Swagger, Helmet, Express Rate Limit
- **Database & Queue**: PostgreSQL, Redis, BullMQ
- **Storage & Infra**: S3-compatible private object storage (local disk in dev), SMTP/Amazon SES, Docker & Docker Compose, Nginx

## Architecture Highlights

ELMS isolates its four most business-critical domains into independent backend modules (`apps/api/src/engines/`):
1. **Leave Calculation Engine** — schedules, holidays, half-day/hourly/DST, sandwich rules, proration.
2. **Balance Ledger Engine** — append-only balance ledger with reversal entries, reservations, and idempotent accruals.
3. **Approval Workflow Engine** — state machine, multi-level/parallel/conditional routing, snapshots, delegation, and SLA escalation.
4. **Notification Engine** — queued email + in-app notifications with retries, deduplication, and delivery logs.

## Documentation Index

| Document | Purpose |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Monorepo structure, Express layered architecture, 4 core engines, multi-tenancy |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | PostgreSQL / Prisma schema design across all ~39 ELMS entities |
| [API_DOCUMENTATION.md](API_DOCUMENTATION.md) | Versioned `/api/v1/*` REST contracts, auth, pagination, and error format |
| [BUSINESS_RULES.md](BUSINESS_RULES.md) | Leave calculations, state machine, ledger rules, workflows, and edge cases |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Docker, environments, non-destructive migrations, backups, and rollback |
| [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) | Environment variable reference for API, Web, Workers, and Infra |
| [TESTING.md](TESTING.md) | Unit, integration, E2E, and concurrency test strategy |
| [docs/PHASE_PLAN.md](docs/PHASE_PLAN.md) | 8-phase build plan with per-phase deliverables and exit gates |
| [docs/REQUIREMENTS_ANALYSIS.md](docs/REQUIREMENTS_ANALYSIS.md) | PRD ambiguities, risks, configurable defaults, and legal/HR sign-off items |
| [docs/RBAC_MATRIX.md](docs/RBAC_MATRIX.md) | Role, permission, and data-scope authorization matrix |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | UI/UX tokens, role-based navigation, layouts, and component rules |

## Phased Build Roadmap

1. **Phase 1 — Foundation**: Project setup, Docker/Postgres/Redis, Prisma schema baseline, auth (Argon2id, JWT + refresh rotation, MFA/SSO hooks), RBAC, multi-org & employee directory.
2. **Phase 2 — Configuration**: Dynamic leave types, leave policies & versioning, working calendars/shifts, holiday calendars, and policy assignments.
3. **Phase 3 — Leave Engine**: Balance ledger, accrual/proration, calculation preview, validation, idempotent submission, and pending reservations.
4. **Phase 4 — Approval Engine**: Workflow builder, single/sequential/parallel/conditional routing, manager dashboard, delegation, reminders, and SLA escalation.
5. **Phase 5 — Employee Experience**: Employee dashboard, leave history, personal/team calendars, cancellation, modification requests, and email/in-app notifications.
6. **Phase 6 — HR Administration**: Balance adjustments/reversals, carry-forward/expiry/encashment runs, onboarding, transfers, offboarding, and bulk CSV/Excel imports.
7. **Phase 7 — Reporting & Analytics**: Employee/Manager/HR analytics dashboards, utilization/absence trends, and permission-scoped CSV/PDF exports.
8. **Phase 8 — Production Readiness**: Security hardening, full concurrency/E2E suite, performance tuning, observability, and staging/production deployment runbooks.

## Getting Started (Local Development)

1. Start infrastructure services:
   ```bash
   docker compose up -d
   ```
2. Copy environment files (`apps/api/.env.example` -> `apps/api/.env`, `apps/web/.env.example` -> `apps/web/.env`).
3. Install dependencies, generate Prisma client, run migrations, and seed:
   ```bash
   pnpm install
   pnpm db:generate
   pnpm db:migrate
   pnpm db:seed
   ```
4. Start API & Web dev servers:
   ```bash
   pnpm dev
   ```
5. Run verification & E2E suites:
   ```bash
   pnpm typecheck && pnpm build
   pnpm --filter @elms/api test:unit
   pnpm --filter @elms/api test:integration
   pnpm test:e2e
   ```
   *(On Windows PowerShell, use `pnpm.cmd` if `pnpm.ps1` is blocked by execution policy.)*

## Production & Cloud Deployment

### Option A: Docker Compose Production Stack
1. Generate production secrets and configure [.env.production](.env.production.example):
   ```bash
   node scripts/generate-prod-env.mjs
   ```
2. Start the full containerized stack (`postgres`, `redis`, `minio`, `api`, `worker`, `web` Nginx):
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d
   ```
3. Run forward-only migrations, S3 bucket setup, and clean organization/Super Admin bootstrap (never run `db:seed` in production):
   ```bash
   pnpm --filter @elms/api db:migrate:deploy
   node scripts/init-s3-bucket.mjs --verify
   pnpm --filter @elms/api db:bootstrap:prod
   ```
   See [DEPLOYMENT.md](DEPLOYMENT.md) for TLS (`nginx/nginx.tls.conf`), required `BOOTSTRAP_*` variables, backups (`scripts/backup-db.sh`), and restore drills (`scripts/restore-db.sh`).

### Option B: Free-Tier Cloud Deployment (Neon + Render)
ELMS includes a ready-to-import [render.yaml](render.yaml) Blueprint (Static React SPA + `/api/v1/*` proxy rewrite + Docker Express API) paired with a free **Neon** PostgreSQL database:
1. Create a Neon project and apply migrations (`pnpm --filter @elms/api db:migrate:deploy`) + `db:bootstrap:prod` (or `db:seed` for a demo database).
2. Import [render.yaml](render.yaml) as a Render Blueprint and provide `DATABASE_URL` and a 64-hex-char `ENCRYPTION_KEY`.
3. Verify the live deployment in one command:
   ```bash
   pnpm verify:live https://elms-web.onrender.com
   ```
   Or run the full Playwright E2E suite against the live URL:
   ```powershell
   $env:E2E_BASE_URL="https://elms-web.onrender.com"
   pnpm.cmd test:e2e
   ```

## Development Seed & Demo Accounts (`acme-enterprise`)

> **Security Warning**: Development seed credentials exist strictly for local `development` or non-production demo environments (`ALLOW_DEV_SEED=true` and `NODE_ENV !== production`) and must **never** be seeded or enabled in `production`.

All dev accounts use password: `ElmsDev@2026!` (login works via official email OR employee ID).

| Role | Email | Employee ID | Department | Reports To |
| --- | --- | --- | --- | --- |
| Super Admin | `superadmin@acme.local` | `EMP-0001` | Operations | — (Routes to HR Admin) |
| HR Admin | `hradmin@acme.local` | `EMP-0002` | Human Resources | — (Org-wide approval queue) |
| Manager | `manager@acme.local` | `EMP-0003` | Engineering | `EMP-0001` (Super Admin) |
| Employee | `employee@acme.local` | `EMP-0004` | Engineering | `EMP-0003` (Manager) |
| Employee (Probation) | `finance.employee@acme.local` | `EMP-0005` | Finance | — (Routes to HR Admin) |
