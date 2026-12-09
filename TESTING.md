# ELMS Testing Strategy & Quality Gates

Every phase requires passing automated tests before moving to the next phase.

## 1. Test Pyramid & Tooling

- **Unit Tests** (`Vitest` / `Jest`): Pure domain logic — leave calculation engine, proration, sandwich rules, TZ/DST hourly splits, balance ledger math, state machine transitions, permission resolver.
- **Integration Tests** (`Vitest` + `Supertest` + real test PostgreSQL & Redis): Full Express HTTP pipeline, Zod validation, JWT/refresh rotation, RBAC (`403`), cross-tenant isolation (`403`/`404`), Prisma transactions, BullMQ enqueueing, CSV/Excel import parser.
- **Concurrency Tests** (`Promise.all` against PostgreSQL):
  - Simultaneous leave requests racing for the same remaining balance (only valid subset succeeds; balance never drops below allowed negative limit).
  - Duplicate submission with identical `Idempotency-Key` (returns original request without double reservation).
  - Competing approver actions on the same assignment (first wins, second gets `409 Conflict`).
  - Concurrent balance adjustment + leave approval on same balance account.
  - Duplicate execution of identical accrual period job (idempotent; zero double-credit).
- **End-to-End Tests** (`Playwright` against running Web + API + DB):
  - Employee applies leave -> calculation preview matches -> Manager approves -> in-app & email notification generated -> balance ledger updated.
  - HR adjusts entitlement with reason -> audit log recorded.
  - Employee cancels future approved leave -> balance restored via reversal entry.
  - Unauthorized cross-employee / cross-tenant access blocked by backend.

## 2. Critical Edge Cases Matrix (Section 20 Coverage)

Every test suite in Phases 3–8 must verify:
- Insufficient balance, overlapping requests, leave entirely on weekends/holidays, spanning weekends/holidays, half-day/hourly across DST, backdated limits, probation restrictions, max consecutive days, inactive leave type, suspended employee, dates past `lastWorkingDate`, invalid/oversized attachments.
- Absent/deactivated/transferred approver, missing manager, self-approval blocked, rejection without reason blocked, stale approval links, expired delegation, workflow edited mid-flight, missed SLA escalation (without auto-approve).
- Duplicate accrual jobs, carry-forward expiry, mid-year join/exit, policy transfer, rehire record preservation, year boundary & policy effective-date boundary.
- Email/SMTP outage does not roll back leave submission; duplicate webhook/queue delivery is idempotent; expired session/refresh reuse revokes family.

## 3. Verification Commands

```bash
pnpm typecheck
pnpm build
pnpm --filter @elms/api test:unit
pnpm --filter @elms/api test:integration
pnpm test:e2e
pnpm verify:live https://elms-web.onrender.com
```

To run the Playwright browser E2E suite directly against a deployed environment:

```powershell
$env:E2E_BASE_URL="https://elms-web.onrender.com"
pnpm.cmd test:e2e
```

## 4. Load & Concurrency Stress Testing (`k6` & Node Benchmark)

Run the k6 stress script or the zero-dependency Node HTTP benchmark against a running API instance:

```bash
k6 run apps/api/tests/load/elms-stress.k6.js
node scripts/load-benchmark.mjs
```
