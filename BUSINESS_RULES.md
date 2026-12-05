# ELMS Business Rules Specification

This document translates the ELMS v1.0 PRD business rules into deterministic backend invariants.

---

## 1. Leave Calculation Rules

1. **Schedule-Driven Working Days**: Evaluate each date in `[startDate, endDate]` against the employee's assigned `working_calendar` (Mon–Fri, Mon–Sat, custom weekly, rotating shift) and `holiday_calendar` in the employee's `timezone`.
2. **Half-Day & Hourly Requests**:
   - Half-day (`FIRST_HALF`, `SECOND_HALF`) deducts `0.5` working days only if the date is a scheduled working day and leave type sets `allowHalfDay = true`.
   - Hourly requests convert `(startTime, endTime)` in employee `timezone` to UTC safely across DST transitions, validate against scheduled shift hours and configurable daily min/max hour limits, and compute fractional day/hour units per policy.
3. **Sandwich Rules** (configurable per `leave_policy_leave_types.sandwich_rule_json`):
   - `DISABLED`: Weekends and public holidays inside `[startDate, endDate]` are never counted.
   - `INTERVENING_WEEKENDS_ONLY`: Non-working weekend days flanked on both sides by leave days in the same request are counted.
   - `INTERVENING_ALL_NON_WORKING`: Both intervening weekends and holidays flanked by leave days are counted.
   - `ADJACENT_NON_WORKING` (optional threshold): Configurable edge rule if leave spans right before and after a weekend/holiday block.
   - Every sandwich day is explicitly labeled `SANDWICH` in the pre-submission breakdown.
4. **Validation Gates**:
   - `startDate <= endDate`; past dates allowed only when `allowBackdated = true` and within `backdateLimitDays`.
   - Employee must be `ACTIVE` or `PROBATION` (and eligible under `probationEligible`); dates must not extend past `lastWorkingDate`.
   - Reject overlapping/duplicate requests (excluding `DRAFT`, `REJECTED`, `CANCELLED`, `REVOKED`, `EXPIRED`, `WITHDRAWN`).
   - Enforce `advanceNoticeDays`, `bookingHorizonDays`, `minDuration`, `maxDuration`, `maxConsecutiveDays`, `attachmentThresholdDays`, and `maxNegativeBalance`.

## 2. Leave State Machine (15 States)

Allowed statuses:
`DRAFT`, `SUBMITTED`, `PENDING_APPROVAL`, `PENDING_HR_REVIEW`, `PENDING_MANAGER_APPROVAL`, `PENDING_ADDITIONAL_APPROVAL`, `APPROVED`, `PARTIALLY_APPROVED`, `REJECTED`, `CANCELLED`, `CANCELLATION_REQUESTED`, `CANCELLATION_PENDING_APPROVAL`, `REVOKED`, `EXPIRED`, `WITHDRAWN`.

Key deterministic transitions:
- `DRAFT` -> `SUBMITTED` -> (`PENDING_MANAGER_APPROVAL` | `PENDING_HR_REVIEW` | `PENDING_APPROVAL`)
- `PENDING_*` -> `PENDING_ADDITIONAL_APPROVAL` (next workflow step) | `APPROVED` (final step) | `PARTIALLY_APPROVED` (if partial approval enabled) | `REJECTED` (reason required) | `WITHDRAWN` (by employee) | `EXPIRED` (past booking/SLA expiry if configured)
- `APPROVED` -> `CANCELLED` (future leave when direct cancel permitted) | `CANCELLATION_REQUESTED` -> `CANCELLATION_PENDING_APPROVAL` -> `CANCELLED` (or back to `APPROVED` if cancel rejected) | `REVOKED` (HR/Super Admin audited action)
- All transitions append to `leave_application_history` (`fromStatus`, `toStatus`, `actorId`, `approvalStep`, `comment`, `createdAt`). Arbitrary direct status PATCHes are forbidden (`409`).

## 3. Balance Ledger & Accrual Rules

- **Formula**:
  `available_balance = opening_balance + accrued + carry_forward + adjusted - pending_reserved - consumed - expired - encashed`
- **Append-Only**: Errors are corrected strictly via `REVERSAL` entries referencing `reversedTransactionId`.
- **Pending Strategies**:
  - `RESERVE_ON_SUBMIT`: `RESERVE` on submit -> `RELEASE` + `CONSUME` on final approval; `RELEASE` on reject/withdraw/cancel/expire.
  - `DEDUCT_ON_APPROVAL`: No reservation at submit; `CONSUME` on final approval (re-validates balance at approval time under lock).
- **Accrual & Proration**:
  - Supports `FRONT_LOADED`, `MONTHLY`, `QUARTERLY`, `DAILY`, and `CUSTOM`.
  - Proration on mid-period join or policy transfer uses `DAILY_PRO_RATA` or `MONTHLY_CUTOFF` (e.g., join before cutoff day = full month credit) with configurable rounding (`NONE`, `NEAREST_HALF`, `FLOOR_HALF`, `CEIL_HALF`, `NEAREST_QUARTER`).
- **Carry-Forward, Expiry & Encashment**:
  - Year-end job caps carried days at `maxCarryForwardDays`, sets `expiryDate` if configured, and enforces `consumptionPriority` (`CARRY_FORWARD_FIRST` vs `CURRENT_FIRST`).
  - Encashment requires explicit HR approval and produces a payroll-exportable record (no hardcoded salary formula).

## 4. Approval Workflow & Edge Cases

- **Snapshots**: Policy version and workflow steps are frozen into the leave application at submission.
- **Anti-Fraud & Continuity**:
  - An employee can never approve their own request (`actorId === employee.userId` -> skip/escalate or reject configuration).
  - Circular reporting lines are rejected on save and guarded at runtime with visited-set cycle detection.
  - Concurrent approvals lock the assignment row (`FOR UPDATE`); second concurrent actor receives `409 Conflict`.
  - Approver offboarding/deactivation triggers controlled HR reassignment while preserving original `approval_assignments` history.
- **Notifications**: Decoupled via BullMQ; email failures log to `email_logs` and retry with exponential backoff without rolling back leave commits.
