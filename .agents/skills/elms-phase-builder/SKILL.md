---
name: elms-phase-builder
description: >-
  Executes a single ELMS implementation phase end-to-end across database, Express API, React UI, RBAC, and tests.
  Use when starting, implementing, or verifying any ELMS phase (Phases 1 through 8).
---

# ELMS Phase Builder

Follow this workflow whenever building an ELMS phase. Never implement multiple phases at once.

## Phase Execution Checklist

```text
Phase Progress:
- [ ] Step 1: Read phase spec in docs/PHASE_PLAN.md and verify prior phase exit gate
- [ ] Step 2: Confirm DB entities in DATABASE_SCHEMA.md and update Prisma schema + migrations
- [ ] Step 3: Implement backend domain engines, services, controllers, Zod schemas, and routes
- [ ] Step 4: Implement React UI views, TanStack Query hooks, forms, and all 4 UI states
- [ ] Step 5: Write unit, integration, concurrency, and E2E tests for phase scope
- [ ] Step 6: Sync root .md docs and run full verification gate
```

## Detailed Steps

1. **Pre-Flight**:
   - Read the target phase in `docs/PHASE_PLAN.md`, relevant rules in `BUSINESS_RULES.md`, permissions in `docs/RBAC_MATRIX.md`, and endpoints in `API_DOCUMENTATION.md`.
   - Ensure the previous phase's build and tests are green before editing.
2. **Schema & Migrations**:
   - Ensure every tenant-owned table has `organizationId` (`UUID`) and composite indexes leading with `organizationId`.
   - Run `prisma migrate dev` (never destructive reset on shared/staging/prod DBs).
   - Update dev seed script if the phase introduces new core configuration or demo records.
3. **Backend Implementation**:
   - Keep `leave-calculation`, `balance-ledger`, `approval-workflow`, and `notification-engine` isolated in `apps/api/src/engines/`.
   - Enforce `authenticate`, `resolveTenant`, `requirePermission`, and `validateRequest` on every route.
   - Wrap multi-step state mutations in `prisma.$transaction` with `Idempotency-Key` support and `FOR UPDATE` row locks where balances or approvals change.
   - Emit `audit_logs` on all state/config/security changes.
4. **Frontend Implementation**:
   - Build responsive screens following `docs/DESIGN_SYSTEM.md`.
   - Implement explicit `loading`, `empty`, `success`, and `error` states on every screen.
   - Use server-side pagination/sorting/filtering for tables and backend calculation preview for leave forms.
5. **Verification Gate (Required Before Completion)**:
   - Run TypeScript typecheck (`tsc --noEmit`), linter, production build (`apps/api` and `apps/web`), migrations, and all unit/integration/concurrency tests.
   - Verify no dead buttons, mocked responses, or unauthenticated/unscoped endpoints remain.
   - Update `README.md`, `API_DOCUMENTATION.md`, `DATABASE_SCHEMA.md`, or `TESTING.md` if contracts changed.
