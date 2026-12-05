---
name: elms-express-endpoint
description: >-
  Scaffolds and validates modular Express + TypeScript + Prisma + Zod REST endpoints under /api/v1.
  Use when adding or modifying backend API routes, controllers, services, validators, or OpenAPI docs in ELMS.
---

# ELMS Express Endpoint Checklist

Follow this structure for every module under `apps/api/src/modules/<module>/`:

```text
<module>/
├── <module>.schema.ts       # Zod schemas for params, query, body
├── <module>.service.ts      # Business orchestration, tenant scope, transactions, audit logs
├── <module>.controller.ts   # Thin HTTP adapter reading req.auth & validated input
└── <module>.routes.ts       # Express Router wiring middleware + OpenAPI JSDoc/registry
```

## Mandatory Implementation Checklist

1. **Middleware Chain on Routes**:
   - `authenticate` (unless public auth endpoint)
   - `resolveTenant` (binds `req.auth.organizationId`)
   - `requirePermission('module:action')`
   - `validateRequest({ params, query, body })`
   - `requireIdempotencyKey` (for mutations requiring idempotency)
2. **Tenant & Scope Enforcement**:
   - Never use `prisma.<model>.findUnique({ where: { id } })` alone on tenant data. Always scope with `organizationId`: `findFirst({ where: { id, organizationId, deletedAt: null } })`.
   - Enforce record scope (`SELF`, `TEAM`, `DEPARTMENT`, `LOCATION`, `ORGANIZATION`) inside the service layer.
3. **Response & Error Format**:
   - Success: `res.status(code).json({ success: true, data, meta })`.
   - Throw typed domain errors (`AppError` subclasses) so centralized error middleware returns `{ success: false, error: { code, message, details, requestId } }`.
4. **Side Effects**:
   - Write `audit_logs` inside the DB transaction for any state/config/security mutation.
   - Enqueue notifications/emails via `notification-engine` **after** transaction commit.
5. **Docs & Tests**:
   - Register endpoint in OpenAPI/Swagger and `API_DOCUMENTATION.md`.
   - Add integration tests verifying happy path, `400` Zod failure, `401` unauthenticated, `403` wrong permission/scope, and cross-tenant isolation.
