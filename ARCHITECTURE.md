# ELMS System Architecture

## 1. High-Level Architecture

ELMS is structured as a modular TypeScript monorepo separating the React SPA, the Express REST API + Background Workers, and shared Zod/TypeScript contracts.

```text
elms/
├── apps/
│   ├── api/                        # Node.js + Express + TypeScript backend
│   │   ├── prisma/                 # schema.prisma, migrations/, seed.ts
│   │   └── src/
│   │       ├── config/             # env validation, logger, db, redis, swagger
│   │       ├── middleware/         # auth, rbac, tenantScope, rateLimit, validate, errorHandler
│   │       ├── engines/            # 4 INDEPENDENT CORE MODULES
│   │       │   ├── leave-calculation/
│   │       │   ├── balance-ledger/
│   │       │   ├── approval-workflow/
│   │       │   └── notification-engine/
│   │       ├── modules/            # Feature modules (routes -> controller -> service -> schema)
│   │       │   ├── auth/
│   │       │   ├── organizations/
│   │       │   ├── employees/
│   │       │   ├── roles/
│   │       │   ├── leave-types/
│   │       │   ├── policies/
│   │       │   ├── calendars/
│   │       │   ├── leaves/
│   │       │   ├── approvals/
│   │       │   ├── notifications/
│   │       │   ├── reports/
│   │       │   ├── imports-exports/
│   │       │   ├── audit/
│   │       │   └── settings/
│   │       ├── workers/            # BullMQ workers (emails, accruals, carry-forward, SLA, exports)
│   │       ├── storage/            # Local dev storage & S3-compatible private storage adapter
│   │       ├── app.ts              # Express app wiring
│   │       ├── server.ts           # HTTP server & graceful shutdown
│   │       └── worker.ts           # Dedicated BullMQ worker process entrypoint
│   └── web/                        # React + TypeScript + Vite SPA
│       └── src/
│           ├── app/                # Router, providers (QueryClient, Auth, Theme)
│           ├── components/         # shadcn/ui primitives + shared enterprise UI (DataTable, PageHeader)
│           ├── features/           # Feature-sliced UI modules matching backend domains
│           ├── hooks/              # Shared hooks (permissions, debounce, pagination)
│           └── lib/                # Axios/fetch API client, token refresh queue, Zod schemas
├── packages/
│   └── shared/                     # Shared TypeScript types, enums, status codes, Zod primitives
├── docs/                           # Phase plan, requirements analysis, RBAC matrix, design system
├── docker-compose.yml              # Postgres, Redis, Mailpit (dev SMTP), MinIO (dev S3)
└── .agents/                        # Rules, skills, and specialized agent definitions
```

## 2. Express Request Lifecycle

Every `/api/v1/*` request follows a strict unidirectional pipeline:

1. **Ingress & Security Middleware**: `requestId` assignment -> structured HTTP logger -> Helmet headers -> CORS -> JSON body limit -> Rate limiter -> CSRF origin/double-submit check.
2. **Authentication (`authenticate`)**: Verifies short-lived JWT access token (or session cookie), loads active user/session state, checks account/session revocation.
3. **Tenant Isolation (`resolveTenant`)**: Binds `req.auth.organizationId` from verified token/session (or authorized Super Admin context header), preventing cross-tenant access at the service & DB layers.
4. **Authorization (`requirePermission`)**: Verifies granular permission keys (e.g., `leave:approve`, `balance:adjust`) and attaches permitted data scope (`SELF | TEAM | DEPARTMENT | LOCATION | ORGANIZATION`).
5. **Input Validation (`validateRequest`)**: Validates `params`, `query`, and `body` via Zod schemas; rejects malformed input before controllers execute.
6. **Controller -> Service -> Engine**:
   - Controllers never contain business logic or direct Prisma calls.
   - Services open Prisma transactions (`prisma.$transaction`), enforce record-level scope, call the independent domain engines, persist state, and write `audit_logs`.
   - Post-commit hooks enqueue BullMQ jobs (`notification-engine`, async exports).
7. **Centralized Error Handler**: Maps domain errors (`InsufficientBalanceError`, `InvalidStateTransitionError`, `ConflictError`, `ForbiddenError`, `ZodError`) into a uniform error JSON envelope with `requestId`.

## 3. Four Independent Core Backend Engines

| Engine | Responsibility | Inputs | Outputs | Strict Boundary |
| --- | --- | --- | --- | --- |
| **Leave Calculation** | Calendar/working days, weekends, holidays, half-day, hourly/DST, sandwich rules, proration | Employee schedule, holiday calendar, TZ, policy version, date/time range | Breakdown DTO (`workingDays`, `sandwichDays`, `deductibleUnits`, validation issues) | Never writes to ledger or workflow tables |
| **Balance Ledger** | Append-only transactions, opening, accrual, reservation, consumption, reversal, expiry, encashment | Locked `leave_balance_accounts` row, amount, txType, idempotency key | New `leave_balance_transactions` row + updated materialized summary fields | Never deletes/updates historical rows; always uses DB locks |
| **Approval Workflow** | State machine, routing evaluation, workflow snapshot, delegation, SLA reminders & escalation | Leave request, workflow config/snapshot, actor, action, org hierarchy | Next status, `approval_assignments`, `approval_actions`, `leave_application_history` | Never mutates balances directly (delegates to Ledger via Service) |
| **Notification Engine** | Template rendering, preference check, in-app rows, BullMQ email dispatch, retries & logs | Event type, recipient(s), payload, idempotency key | `notifications` rows + queued BullMQ jobs + `email_logs` | Never runs inside or rolls back the leave DB transaction |

## 4. Multi-Tenancy Strategy

- Shared PostgreSQL database with mandatory `organization_id` UUID foreign key on every tenant-owned table.
- Composite indexes lead with `(organization_id, ...)` for query isolation and performance.
- Prisma repository/service helpers require `organizationId` as an explicit parameter (no global unscoped `findUnique({ where: { id } })` on tenant tables — always use `findFirst({ where: { id, organizationId } })` or compound unique constraints `(organizationId, id)`).
- Single-organization deployments simply operate with one active `organizations` row while keeping full isolation intact for future multi-org expansion.

## 5. Background Job Architecture (Redis + BullMQ)

| Queue | Jobs | Retry & Idempotency |
| --- | --- | --- |
| `notifications.email` | Invitation, verification, reset, leave events, SLA alerts | Exponential backoff (5 attempts); `dedupeKey` checked against `email_logs` |
| `leave.accruals` | Daily/monthly/quarterly/annual accrual & proration runs | Deterministic `periodKey` unique constraint prevents double-crediting |
| `leave.year-end` | Carry-forward calculation, carry-forward expiry sweep | Deterministic `leaveYear + policyVersion + employeeId` key |
| `approvals.sla` | Reminder notifications & escalation routing on SLA breach | Scheduled repeatable + delayed jobs keyed by `assignmentId + step` |
| `data.jobs` | Bulk CSV/Excel imports & async large CSV/PDF report exports | Job status tracked in `import_jobs` / `export_jobs` |
