---
name: elms-leave-engine
description: >-
  Implements and verifies the ELMS Leave Calculation Engine and Append-Only Balance Ledger Engine.
  Use when working on leave day/hour calculations, sandwich rules, proration, accruals, carry-forward, expiry, encashment, or balance transactions.
---

# ELMS Leave Calculation & Balance Ledger Skill

Use this guide whenever modifying `apps/api/src/engines/leave-calculation/` or `apps/api/src/engines/balance-ledger/`.

## 1. Leave Calculation Engine Rules

1. **Load Exact Inputs**:
   - Employee profile (`joiningDate`, `probationEndDate`, `lastWorkingDate`, `employmentStatus`, `timezone`).
   - Assigned `working_calendar` + `working_calendar_days` (never assume Mon–Fri).
   - Assigned `holiday_calendar` + `holidays` in `[startDate, endDate]`.
   - Effective `leave_policy_version` and `leave_policy_leave_types` on the leave start date.
2. **Day Classification**:
   - Classify each date: `WORKING` | `WEEKEND` | `HOLIDAY`.
   - Apply `sandwich_rule_json` (`DISABLED` | `INTERVENING_WEEKENDS_ONLY` | `INTERVENING_ALL_NON_WORKING`) and relabel counted intervening non-working days as `SANDWICH`.
3. **Half-Day & Hourly (DST-Safe)**:
   - Half-day (`FIRST_HALF`, `SECOND_HALF`): validate `allowHalfDay` and scheduled working day; deduct `0.500`.
   - Hourly: convert local `(date, startTime, endTime)` via employee IANA `timezone` to UTC; compute exact elapsed minutes across DST transitions; validate against scheduled shift window and daily limits; convert to fractional days using `workingCalendar.hoursPerDay` (stored as `Decimal(8,3)`).
4. **Validation Checks**:
   - `startDate <= endDate`, active employee & leave type, past-date `allowBackdated` & `backdateLimitDays`, `advanceNoticeDays`, `bookingHorizonDays`, `minDuration`/`maxDuration`/`maxConsecutiveDays`, `probationEligible`, `lastWorkingDate` boundary, overlap detection against active statuses, and `attachmentThresholdDays`.

## 2. Balance Ledger Engine Rules

1. **Concurrency Lock**:
   - Always run inside `prisma.$transaction` and execute `SELECT * FROM leave_balance_accounts WHERE id = $1 FOR UPDATE` before evaluating `available_balance`.
2. **Append-Only Transactions**:
   - Valid `tx_type`: `OPENING`, `ACCRUAL`, `CARRY_FORWARD`, `ADJUSTMENT`, `RESERVE`, `RELEASE`, `CONSUME`, `EXPIRY`, `ENCASHMENT`, `REVERSAL`.
   - Never `UPDATE` or `DELETE` posted `leave_balance_transactions`. Corrections insert a `REVERSAL` row referencing `reversed_transaction_id`.
3. **Pending Balance Strategy**:
   - `RESERVE_ON_SUBMIT`: `RESERVE` on submit -> `RELEASE` + `CONSUME` on approval; `RELEASE` on reject/withdraw/cancel/expire.
   - `DEDUCT_ON_APPROVAL`: No `RESERVE` on submit -> re-check balance under lock and `CONSUME` on final approval.
4. **Idempotency**:
   - Enforce unique `(organization_id, idempotency_key)` on `leave_balance_transactions` and deterministic `period_key` for accrual/carry-forward/expiry batch runs.

## 3. Required Tests

- Unit tests: Mon–Sat/custom schedules, half-day, hourly across spring/fall DST, all sandwich modes, joining-date proration, rounding rules, carry-forward priority.
- Concurrency tests: 5 simultaneous leave requests competing for balance for 2; duplicate accrual run; duplicate `Idempotency-Key` submit.
