# Enterprise Leave Management System (ELMS)

A secure, multi-tenant, policy-driven **Enterprise Leave Management System** built in **8 incremental phases** with **React, TypeScript, Node.js, Express, and PostgreSQL**.

> **Status**: Phases 1–8 implemented (Foundation, Configuration, Leave & Ledger Engine, Approval Workflow Engine, Employee Experience & Notification Engine, HR Administration, Reporting & Analytics, and Production Readiness).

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

## Development Seed & Demo Credentials (Phase 1)

> **Security Warning**: Development seed credentials exist strictly for local `development` environments (`ALLOW_DEV_SEED=true` and `NODE_ENV !== production`) and must **never** be seeded or enabled in `production`.

### Quick Start (Local Development)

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
6. Production stack (`api`, `worker`, `web` Nginx, Postgres, Redis, MinIO):
   ```bash
   docker compose -f docker-compose.prod.yml up --build -d
   ```

### Dev-Only Demo Accounts (`acme-enterprise`)

All dev accounts use password: `ElmsDev@2026!` (login works via official email OR employee ID).

| Role | Email | Employee ID | Department |
| --- | --- | --- | --- |
| Super Admin | `superadmin@acme.local` | `EMP-0001` | Operations |
| HR Admin | `hradmin@acme.local` | `EMP-0002` | Human Resources |
| Manager | `manager@acme.local` | `EMP-0003` | Engineering |
| Employee | `employee@acme.local` | `EMP-0004` | Engineering |
| Employee (Probation) | `finance.employee@acme.local` | `EMP-0005` | Finance |
