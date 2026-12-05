# Enterprise Leave Management System (ELMS) — Agent & Project Rules

This repository implements the **Enterprise Leave Management System (ELMS)** in **8 structured phases** based on the ELMS v1.0 PRD.
Never generate the entire application in one pass. Work strictly within the active phase defined in [docs/PHASE_PLAN.md](docs/PHASE_PLAN.md).

## 1. Approved Technology Stack

> Stack Adaptation Note: The original PRD suggested NestJS; the approved stack for this project is **Node.js + Express + TypeScript**. All modular service boundaries and architectural invariants from the PRD apply unchanged.

- **Frontend**: React, TypeScript, Vite, Tailwind CSS, shadcn/ui, React Hook Form, Zod, TanStack Query, Recharts
- **Backend**: Node.js, Express, TypeScript, Zod (request/env validation), Swagger/OpenAPI
- **Database & ORM**: PostgreSQL + Prisma ORM (UUID PKs, foreign keys, composite indexes, row-level locking)
- **Queue & Cache**: Redis + BullMQ (email/notification queue, accrual/expiry/escalation jobs)
- **Auth & Security**: Argon2id (or bcrypt) password hashing, JWT access + rotating refresh tokens, HttpOnly secure cookies, CSRF protection, MFA (TOTP), SSO hooks (SAML 2.0 / OIDC), rate limiting, Helmet
- **Storage**: Local filesystem in `development`; S3-compatible private object storage with short-lived signed URLs in `staging`/`production`
- **Infra**: Docker + Docker Compose, Nginx, GitHub Actions / CI

## 2. Core Architectural Invariants (Non-Negotiable)

1. **Four Independent Domain Engines** (Backend only — never embed in Express route handlers or React components):
   - `leave-calculation` (`src/engines/leave-calculation/`): Calendar days, working schedules, holidays, half-day/hourly/DST, sandwich rules, proration.
   - `balance-ledger` (`src/engines/balance-ledger/`): Append-only ledger (`leave_balance_transactions`), opening/accrual/carry-forward/reservation/consumption/expiry/encashment/reversal. Never delete or mutate historical ledger rows; correct errors only via reversal + replacement entries.
   - `approval-workflow` (`src/engines/approval-workflow/`): State machine enforcement, single/sequential/parallel/conditional routing, workflow snapshot on submission, self-approval & cycle prevention, delegation, SLA escalation.
   - `notification-engine` (`src/engines/notification-engine/`): Centralized notification events, BullMQ retries with backoff, deduplication/idempotency, delivery logs, in-app unread state. Email failure must **never** roll back a committed leave transaction.
2. **Multi-Tenant Organization Isolation**: Every tenant-scoped table includes `organization_id`. Both service methods and database queries must enforce `organization_id` from the authenticated context.
3. **Backend-Driven Authorization & Calculations**: Navigation visibility is never authorization. Every API endpoint enforces RBAC permissions and record-level scope on the server. All leave calculations, validations, and balance checks run on the server.
4. **Transactions, Locking & Idempotency**: Leave submission, cancellation, approval decisions, balance adjustments, and accrual jobs must run inside database transactions with appropriate locking (`SELECT ... FOR UPDATE` / serializable isolation) and idempotency keys.
5. **Immutable Audit Trail & Snapshots**:
   - Leave applications snapshot the applicable `leave_policy_version` and `approval_workflow` at submission time.
   - Audit logs (`audit_logs`) record actor, action, entity type/ID, old/new values, timestamp, IP/request metadata, and reason/comment; no update/delete endpoints may exist for audit logs.
6. **Zero Fake/Placeholder Deliverables**: No hardcoded demo dashboard metrics, no mock API responses in app code, no dead buttons. A feature is complete only when **UI + API + DB persistence + RBAC permissions + automated tests** all pass.

## 3. Repository Structure & Documentation

- Core docs (PRD-mandated):
  - [README.md](README.md) — Setup, scripts, dev credentials, project overview
  - [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, Express module layering, 4 core engines
  - [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) — PostgreSQL/Prisma schema, entities, indexes, isolation
  - [API_DOCUMENTATION.md](API_DOCUMENTATION.md) — `/api/v1/*` contracts, pagination, error envelope
  - [BUSINESS_RULES.md](BUSINESS_RULES.md) — Leave calculations, state machine, ledger, edge cases
  - [DEPLOYMENT.md](DEPLOYMENT.md) — Docker, environments, migrations, backup & rollback
  - [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) — All required/optional env vars
  - [TESTING.md](TESTING.md) — Unit, integration, E2E, and concurrency test strategy
- Planning & governance docs:
  - [docs/PHASE_PLAN.md](docs/PHASE_PLAN.md) — 8-phase implementation roadmap and exit gates
  - [docs/REQUIREMENTS_ANALYSIS.md](docs/REQUIREMENTS_ANALYSIS.md) — Ambiguities, risks & configurable defaults
  - [docs/RBAC_MATRIX.md](docs/RBAC_MATRIX.md) — Role, permission & scope matrix
  - [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) — UI tokens, layout shell, states & components

## 4. Workspace Customizations

- Rules: `.agents/rules/*.md`
- Skills: `.agents/skills/*/SKILL.md` (`elms-phase-builder`, `elms-leave-engine`, `elms-approval-workflow`, `elms-express-endpoint`, `elms-security-audit`)
- Agent Specs: `.agents/agents/*.md` (`elms-architect`, `elms-domain-engineer`, `elms-frontend-engineer`, `elms-qa-security-reviewer`)
