# ELMS Pre-Coding Requirements Analysis, Risks & Configurable Defaults

Per **PRD Section 32 ("Before coding")**, this document identifies ambiguities, contradictions, architectural risks, and configurable defaults requiring alignment before/during implementation.

---

## 1. Stack Alignment Resolution

- **PRD Section 22** lists `Node.js + NestJS` as a recommended backend framework, while the **user stack preference** is **Node.js + Express + PostgreSQL + React**.
- **Resolution**: Use **Node.js + Express + TypeScript** with explicit modular architecture (`routes -> controllers -> services -> 4 independent domain engines`) and **Prisma + PostgreSQL**. All PRD functional, security, and testing requirements remain unchanged.

---

## 2. Ambiguities & Design Decisions Resolved via Configuration

| Area | Ambiguity in PRD | Risk if Hardcoded | Configurable Default & Org Setting |
| --- | --- | --- | --- |
| **Pending Balance Strategy** (Sec 10) | Supports both "reserve at submission" and "deduct only on approval". | Double-counting or overbooking balances under concurrent requests. | Default: `RESERVE_ON_SUBMIT` (configurable per `leave_policy_versions.pending_strategy`). |
| **Sandwich Rule Scope** (Sec 12) | "Intervening weekends or holidays count" varies widely by region/leave type. | Legal/HR disputes or miscalculated deductions. | Default: `DISABLED` globally; configurable per `(policy_version, leave_type)` via `sandwich_rule_json` (`DISABLED` \| `INTERVENING_WEEKENDS_ONLY` \| `INTERVENING_ALL_NON_WORKING`). |
| **Leave Year Boundary** (Sec 9) | Supports Calendar (Jan–Dec) and Financial year. | Proration and carry-forward run on wrong date. | Default: `CALENDAR` (Jan 1–Dec 31), configurable per organization & policy version (`leave_year_start_month`). |
| **Carry-Forward Consumption Order** (Sec 9) | Carry-forward vs current-year entitlement consumption order. | Carry-forward expires prematurely or never expires. | Default: `CARRY_FORWARD_FIRST`, configurable per `leave_carry_forward_rules.consumption_priority`. |
| **Partial Approval** (Sec 8) | Status enum includes `Partially Approved (if partial approval is supported)`. | Unclear whether manager can approve fewer days than requested. | Default: Disabled (`allowPartialApproval = false`) until explicitly enabled at policy/org level; if enabled, splits/adjusts approved day list with explicit ledger delta. |
| **Hourly Leave Unit Conversion** (Sec 7, 12) | Hourly leave vs daily balance ledger. | Rounding drift between hours and days. | Store ledger quantities in `Decimal(8,3)` **days** (with `hoursPerDay` from assigned `working_calendar` e.g. `8.00` hrs = `1.000` day, or explicit hourly leave type unit). |
| **Self-Registration** (Sec 4) | Optional self-registration with email verification + HR approval. | Unauthorized external signups if left open. | Default: `selfRegistrationEnabled = false` (invite-only); toggleable in `organization_settings`. |
| **Work From Home (WFH)** (Sec 6) | Optional separate absence category. | WFH mixed into paid leave utilization totals. | Track `category = 'WFH' \| 'LEAVE'` on `leave_types`; excluded from leave balance deduction unless configured with quota, reported separately. |
| **SLA Escalation Action** (Sec 11) | Escalate to secondary manager, dept head, or HR; never auto-approve unless configured. | Unreviewed leave gets silently approved. | Default: `allowAutoApproveOnTimeout = false`; escalates assignment + notifies target after `sla_hours`. |
| **Encashment Calculation** (Sec 9) | "Requires approval and payroll export; do not assume a universal salary formula." | Wrong payroll payout across jurisdictions. | Track approved encashment **days/units** + exportable payroll CSV/JSON payload; no salary multiplication inside ELMS. |

---

## 3. High-Impact Technical & Business Risks

1. **Race Conditions on Balance & Approvals**:
   - *Mitigation*: Row-level `SELECT ... FOR UPDATE` on `leave_balance_accounts` and `approval_assignments` inside `prisma.$transaction`, paired with `Idempotency-Key` unique constraints.
2. **Multi-Tenant Data Leakage (IDOR)**:
   - *Mitigation*: Mandatory `organizationId` parameter in all service/repository functions; automated cross-tenant integration tests on every resource endpoint.
3. **Mid-Flight Policy/Workflow Edits**:
   - *Mitigation*: Snapshot `policy_snapshot_json` and `workflow_snapshot_json` onto `leave_applications` at submission; edits only affect future requests unless an explicit audited migration tool is executed.
4. **Timezone & DST Hourly Leave Bugs**:
   - *Mitigation*: Store timestamps in UTC, store employee `timezone` as IANA string (e.g., `Asia/Kolkata`, `America/New_York`), and calculate shift overlaps using IANA DST-aware date math.
5. **Email/SMTP Outage Blocking Leave Submission**:
   - *Mitigation*: Decouple notification dispatch via post-commit BullMQ enqueueing (`email_logs`) with exponential backoff retries.

---

## 4. Items Requiring HR / Legal Sign-Off Before Production

- Statutory leave entitlements (Maternity, Paternity, Adoption, Sick, Bereavement) per operating country/state.
- Sandwich rule applicability and probation eligibility per jurisdiction.
- Carry-forward caps, expiry dates, and encashment eligibility upon offboarding/settlement.
- Data retention period for terminated employee records, medical attachments, and audit logs.
