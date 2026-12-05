---
description: Backend conventions for Node.js, Express, TypeScript, PostgreSQL, Prisma, and BullMQ in ELMS
---

# Backend Express & PostgreSQL Rules

## Layering & Module Boundaries
Organize backend (`apps/api` or `backend/`) strictly by layer:
1. **Routes (`*.routes.ts`)**: Express `Router`, attaches auth, rate-limit, RBAC `requirePermission(...)`, Zod `validateRequest(...)`, and delegates to controller. Zero business logic.
2. **Controllers (`*.controller.ts`)**: Extracts validated `req.body`/`req.query`/`req.params` and `req.auth` (`userId`, `organizationId`, `roles`, `permissions`), calls service, returns standard response envelope. No Prisma calls in controllers.
3. **Services (`*.service.ts`)**: Orchestrates transactions, enforces tenant/record-level scope, calls domain engines, emits audit logs and notification events.
4. **Engines (`src/engines/*`)**: Pure or repository-injected domain engines (`leave-calculation`, `balance-ledger`, `approval-workflow`, `notification-engine`).
5. **Validators (`*.schema.ts`)**: Zod schemas for params, query, and body.

## API Standards
- Prefix all routes with `/api/v1`.
- Standard success envelope: `{ success: true, data, meta?: { page, limit, total, totalPages } }`.
- Standard error envelope: `{ success: false, error: { code, message, details?, requestId } }`.
- Use centralized async error wrapper and global Express error middleware (`ZodError` -> `400`, auth -> `401`, RBAC/tenant -> `403`, not found -> `404`, conflict/idempotency/state-transition -> `409`, validation/business rule -> `422`).
- Every list endpoint supports server-side `page`, `limit` (capped, e.g., max 100), `sortBy`, `sortOrder`, `search`, and module filters.

## Database & Concurrency (Prisma + PostgreSQL)
- Always filter and scope by `organizationId` (from authenticated session/token, never from untrusted client body unless Super Admin cross-org scope explicitly authorized).
- Use `prisma.$transaction(async (tx) => { ... })` for multi-step mutations.
- Lock balance account rows (`SELECT ... FOR UPDATE` via `$queryRaw`) before reserving, deducting, reversing, or adjusting balances.
- Require an `Idempotency-Key` header (or deterministic job key) on leave submission, approval actions, and accrual jobs.
- Never run destructive migrations in production; preserve historical rows via soft delete (`deletedAt`) or status flags.
