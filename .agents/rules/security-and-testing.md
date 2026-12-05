---
description: Security, RBAC, auditability, and testing standards for ELMS
---

# Security, Audit & Testing Rules

## Security & Authorization
- Hash passwords with Argon2id (preferred) or bcrypt (`>= 12` rounds).
- Enforce backend RBAC (`requirePermission('leave:approve')`) AND data scope (`SELF`, `TEAM`, `DEPARTMENT`, `LOCATION`, `ORGANIZATION`) on every endpoint.
- Prevent duplicate `employeeId` and duplicate `officialEmail` within an organization.
- Validate uploaded attachments (MIME magic bytes + extension allowlist + max size), store in private storage (local dev folder or S3 private bucket), and serve only via authorized short-lived signed/streamed endpoints.
- Protect against CSRF, XSS, SQLi (parameterized Prisma queries), brute-force logins (rate limit + configurable account lockout), and sensitive reason leakage on shared team calendars.

## Audit Logging
- Record audit events for: login attempts, account/role/permission changes, employee lifecycle/transfer/offboarding, leave submissions/approvals/rejections/cancellations/modifications, balance adjustments/reversals, policy/workflow/calendar edits, bulk imports/exports, and settings changes.
- Audit records must capture `actorId`, `organizationId`, `action`, `entityType`, `entityId`, `oldValues`, `newValues`, `reason`, `ipAddress`, `userAgent`, and `createdAt`.

## Testing Gate
- Every phase requires automated tests before it can be marked complete:
  - **Unit tests**: calculation rules, proration, sandwich rules, ledger math, state machine transitions, permission checks.
  - **Integration tests**: Express API endpoints + real PostgreSQL test DB (auth, RBAC, tenant isolation, transactions).
  - **Concurrency tests**: simultaneous leave submissions, double-submit idempotency, competing approver actions, duplicate accrual runs.
  - **E2E tests** (as UI modules land): core user journeys across Employee, Manager, and HR/Super Admin.
