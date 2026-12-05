---
name: elms-security-audit
description: >-
  Audits ELMS code for RBAC bypasses, cross-tenant IDORs, concurrency flaws, upload risks, audit gaps, and Section 20 edge cases.
  Use when reviewing a completed phase, performing a security pass, or validating production readiness.
---

# ELMS Security & Edge-Case Audit

Run this audit at the end of every phase (and thoroughly in Phase 8).

## 1. Authorization & Tenant Isolation Audit

- [ ] Every protected route in `apps/api/src/modules/` applies `authenticate`, `resolveTenant`, and `requirePermission(...)`.
- [ ] Every Prisma query on a tenant-owned table explicitly filters by `organizationId` from `req.auth` (never trusting `req.body.organizationId` unless validated Super Admin multi-org switch).
- [ ] Cross-tenant IDOR test: User in Org A requesting Org B resource UUID returns `403` or `404`, never data.
- [ ] Team calendar & reports strip private leave `reason` and medical attachments when actor lacks `leave:read_sensitive_reason`.

## 2. Concurrency, State & Ledger Audit

- [ ] Leave submission, approval actions, and balance adjustments use `prisma.$transaction` + row locks (`FOR UPDATE`).
- [ ] Leave submission and approval actions enforce `Idempotency-Key`.
- [ ] `leave_balance_transactions` and `audit_logs` have **zero** `update` or `delete` calls anywhere in the codebase.
- [ ] Leave status cannot be mutated via generic `PATCH`; only state-machine transitions in `approval-workflow` engine are permitted.

## 3. Input, Auth & Infra Security Audit

- [ ] Passwords hashed with Argon2id (or bcrypt >= 12); refresh tokens hashed in DB with reuse-detection family revocation.
- [ ] Account lockout, rate limiting on `/auth/login`, `/auth/forgot-password`, and `/auth/register`, Helmet headers, and CSRF protection enabled.
- [ ] File uploads validate MIME magic bytes + size limit, store outside public static dirs (private S3 in prod), and download via authorized short-lived checks.
- [ ] No hardcoded demo credentials enabled when `NODE_ENV=production`.
- [ ] Zero raw SQL string interpolation (`$queryRawUnsafe` forbidden unless strictly parameterized).
