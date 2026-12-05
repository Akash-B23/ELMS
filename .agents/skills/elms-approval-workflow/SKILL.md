---
name: elms-approval-workflow
description: >-
  Implements and verifies the ELMS Approval Workflow Engine, 15-state leave machine, routing, delegation, and SLA escalations.
  Use when building or debugging leave status transitions, multi-level/parallel approvals, delegations, escalations, cancellations, or modifications.
---

# ELMS Approval Workflow & State Machine Skill

Use this guide whenever working on `apps/api/src/engines/approval-workflow/` or `apps/api/src/modules/approvals/`.

## 1. Enforced Leave State Machine

Valid statuses: `DRAFT`, `SUBMITTED`, `PENDING_APPROVAL`, `PENDING_HR_REVIEW`, `PENDING_MANAGER_APPROVAL`, `PENDING_ADDITIONAL_APPROVAL`, `APPROVED`, `PARTIALLY_APPROVED`, `REJECTED`, `CANCELLED`, `CANCELLATION_REQUESTED`, `CANCELLATION_PENDING_APPROVAL`, `REVOKED`, `EXPIRED`, `WITHDRAWN`.

- Reject any transition not explicitly permitted in the transition table with `409 Conflict` (`INVALID_STATE_TRANSITION`).
- Every transition must insert a row into `leave_application_history` (`fromStatus`, `toStatus`, `actorId`, `approvalStep`, `comment`, `createdAt`).

## 2. Routing, Snapshots & Safety Guardrails

1. **Snapshot at Submission**: Copy matching `approval_workflows` + `approval_workflow_steps` into `leave_applications.workflow_snapshot_json` on submit. Edits to live workflow configs never silently alter pending requests.
2. **Step Modes**:
   - `SEQUENTIAL`: Advance `currentStep` only after current step assignment(s) approve.
   - `PARALLEL`: Create all step assignments for the parallel group; transition when all required approvers approve (or immediately reject on rejection).
   - `CONDITIONAL`: Evaluate step `condition_json` (leave type, duration > N days, location, employee group) against request attributes.
3. **Safety Guardrails**:
   - **No Self-Approval**: If resolved approver `userId === applicant.userId`, skip/escalate per workflow rule or throw configuration error — never allow self-approval.
   - **Cycle Detection**: Track visited `employeeId` set when traversing reporting chains.
   - **Active Delegation**: If approver has an active `approval_delegations` entry covering `now()` and matching scope, route/authorize delegate and record `delegated_from_id`.
   - **Concurrent Approver Protection**: Lock `approval_assignments` row (`FOR UPDATE`) before recording `approval_actions`. Second concurrent approval/rejection gets `409 Conflict`.
   - **SLA Escalation**: Scheduled BullMQ check escalates overdue `PENDING` assignments to `escalation_target` and logs `approval_escalations`. Never auto-approve unless `allow_auto_approve_on_timeout === true`.
   - **Approver Offboarding**: Reassign `PENDING` assignments via controlled HR reassignment while preserving original `approval_assignments` audit history.

## 3. Cancellation & Modification Flows

- **Pending Withdrawal**: Moves `PENDING_*` -> `WITHDRAWN`; releases any `RESERVE` ledger entry.
- **Approved Cancellation**: Future/ongoing/past rules check policy; either transitions `APPROVED` -> `CANCELLED` directly or creates `leave_cancellation_requests` (`CANCELLATION_REQUESTED` -> `CANCELLATION_PENDING_APPROVAL` -> `CANCELLED`), posting a ledger `REVERSAL` / restoration.
- **Approved Modification**: Creates `leave_modification_requests` preserving `original_snapshot_json`; upon approval, reverses old ledger deduction and posts new calculation atomically.
