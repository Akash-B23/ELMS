---
description: Invariants for the 4 independent ELMS backend engines: Leave Calculation, Balance Ledger, Approval Workflow, and Notification Engine
---

# Domain Engines & Business Invariants

## 1. Leave Calculation Engine
- Always compute using the employee's assigned **work schedule**, **holiday calendar**, **time zone**, **employment dates**, and **policy version** effective on the leave dates.
- Never assume Monday–Friday; respect Monday–Saturday, custom schedules, and rotating shifts.
- Return a structured breakdown: `calendarDays`, `workingDays`, `weekendDays`, `holidayDays`, `sandwichDays`, `requestedUnits`, `deductibleUnits`, `projectedBalanceAfter`, and `warnings`/`validationErrors`.
- Handle half-day (first/second half) and hourly requests with DST-safe timezone conversion (`luxon` or `date-fns-tz` / `Temporal` helper in UTC storage).

## 2. Balance Ledger Engine
- `leave_balance_transactions` is **append-only**. Never `DELETE` or `UPDATE` amount/type on posted transactions.
- Corrections require a **reversal** transaction referencing `reversedTransactionId` plus a new replacement transaction if applicable.
- Support configurable pending balance strategy per policy:
  - `RESERVE_ON_SUBMIT`: reserve pending on submit -> convert to consumed on final approval (or release on reject/withdraw/cancel).
  - `DEDUCT_ON_APPROVAL`: track pending display-only -> deduct on final approval.
- Accrual, carry-forward, and expiry jobs must be **idempotent** using unique job/period keys (`organizationId + employeeId + leaveTypeId + periodKey + txType`).

## 3. Approval Workflow Engine
- Enforce strict leave status state machine; reject invalid status jumps with `409 Conflict`.
- Snapshot the workflow definition and steps onto the leave application at submission so admin workflow edits never silently corrupt in-flight requests.
- Guardrails: prevent self-approval, prevent circular reporting chains, prevent duplicate processing of the same step, and honor active delegations within `[startDate, endDate]`.
- Escalations must **never** auto-approve unless the workflow step explicitly sets `allowAutoApproveOnTimeout: true`.

## 4. Notification Engine
- Persist in-app `notifications` and enqueue email jobs (`email_logs` + BullMQ) asynchronously **after** the DB transaction commits (or via transactional outbox).
- An SMTP/provider outage must never roll back a committed leave application or approval.
- Mandatory security/approval notifications cannot be disabled by user preferences.
