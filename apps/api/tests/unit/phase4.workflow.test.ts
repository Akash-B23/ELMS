import { ApprovalMode, ApproverType, LeaveApplicationStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  assertValidLeaveTransition,
  evaluateStepConditions,
  isValidLeaveTransition,
} from '../../src/engines/approval-workflow/index.js';
import { ConflictError } from '../../src/utils/errors.js';

describe('Phase 4 Unit: Leave State Machine & Workflow Condition Evaluator', () => {
  it('enforces valid 15-state transitions and rejects invalid transitions with 409 ConflictError', () => {
    expect(isValidLeaveTransition(LeaveApplicationStatus.DRAFT, LeaveApplicationStatus.SUBMITTED)).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.SUBMITTED,
        LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
        LeaveApplicationStatus.PENDING_HR_REVIEW,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.PENDING_HR_REVIEW,
        LeaveApplicationStatus.APPROVED,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.APPROVED,
        LeaveApplicationStatus.CANCELLATION_REQUESTED,
      ),
    ).toBe(true);

    // Invalid shortcuts & terminal mutations must be blocked
    expect(isValidLeaveTransition(LeaveApplicationStatus.DRAFT, LeaveApplicationStatus.APPROVED)).toBe(false);
    expect(isValidLeaveTransition(LeaveApplicationStatus.REJECTED, LeaveApplicationStatus.APPROVED)).toBe(false);
    expect(isValidLeaveTransition(LeaveApplicationStatus.CANCELLED, LeaveApplicationStatus.APPROVED)).toBe(false);

    expect(() =>
      assertValidLeaveTransition(LeaveApplicationStatus.REJECTED, LeaveApplicationStatus.APPROVED),
    ).toThrow(ConflictError);

    try {
      assertValidLeaveTransition(LeaveApplicationStatus.DRAFT, LeaveApplicationStatus.APPROVED);
    } catch (err) {
      expect(err).toBeInstanceOf(ConflictError);
      expect((err as ConflictError).statusCode).toBe(409);
      expect((err as ConflictError).code).toBe('INVALID_STATE_TRANSITION');
    }
  });

  it('evaluates conditional routing rules accurately', () => {
    const attrs = {
      leaveTypeId: 'lt-annual',
      departmentId: 'dept-eng',
      locationId: 'loc-nyc',
      requestedUnits: 6,
    };

    expect(evaluateStepConditions(null, attrs)).toBe(true);
    expect(
      evaluateStepConditions(
        { leaveTypeIds: ['lt-annual'], minDurationDays: 5, maxDurationDays: 10 },
        attrs,
      ),
    ).toBe(true);
    expect(evaluateStepConditions({ minDurationDays: 7 }, attrs)).toBe(false);
    expect(evaluateStepConditions({ departmentIds: ['dept-hr'] }, attrs)).toBe(false);
    expect(evaluateStepConditions({ locationIds: ['loc-nyc'] }, attrs)).toBe(true);

    // Type sanity check on workflow enums
    expect(ApprovalMode.PARALLEL).toBe('PARALLEL');
    expect(ApproverType.REPORTING_MANAGER).toBe('REPORTING_MANAGER');
  });
});
