import { LeaveApplicationStatus, type Prisma } from '@prisma/client';
import { ConflictError } from '../../utils/errors.js';

export const ALLOWED_LEAVE_TRANSITIONS: Record<LeaveApplicationStatus, LeaveApplicationStatus[]> = {
  [LeaveApplicationStatus.DRAFT]: [LeaveApplicationStatus.SUBMITTED],
  [LeaveApplicationStatus.SUBMITTED]: [
    LeaveApplicationStatus.PENDING_APPROVAL,
    LeaveApplicationStatus.PENDING_HR_REVIEW,
    LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
    LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
    LeaveApplicationStatus.APPROVED,
    LeaveApplicationStatus.REJECTED,
    LeaveApplicationStatus.WITHDRAWN,
    LeaveApplicationStatus.EXPIRED,
  ],
  [LeaveApplicationStatus.PENDING_APPROVAL]: [
    LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
    LeaveApplicationStatus.PENDING_HR_REVIEW,
    LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
    LeaveApplicationStatus.APPROVED,
    LeaveApplicationStatus.PARTIALLY_APPROVED,
    LeaveApplicationStatus.REJECTED,
    LeaveApplicationStatus.WITHDRAWN,
    LeaveApplicationStatus.EXPIRED,
  ],
  [LeaveApplicationStatus.PENDING_MANAGER_APPROVAL]: [
    LeaveApplicationStatus.PENDING_APPROVAL,
    LeaveApplicationStatus.PENDING_HR_REVIEW,
    LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
    LeaveApplicationStatus.APPROVED,
    LeaveApplicationStatus.PARTIALLY_APPROVED,
    LeaveApplicationStatus.REJECTED,
    LeaveApplicationStatus.WITHDRAWN,
    LeaveApplicationStatus.EXPIRED,
  ],
  [LeaveApplicationStatus.PENDING_HR_REVIEW]: [
    LeaveApplicationStatus.PENDING_APPROVAL,
    LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
    LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
    LeaveApplicationStatus.APPROVED,
    LeaveApplicationStatus.PARTIALLY_APPROVED,
    LeaveApplicationStatus.REJECTED,
    LeaveApplicationStatus.WITHDRAWN,
    LeaveApplicationStatus.EXPIRED,
  ],
  [LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL]: [
    LeaveApplicationStatus.PENDING_APPROVAL,
    LeaveApplicationStatus.PENDING_HR_REVIEW,
    LeaveApplicationStatus.APPROVED,
    LeaveApplicationStatus.PARTIALLY_APPROVED,
    LeaveApplicationStatus.REJECTED,
    LeaveApplicationStatus.WITHDRAWN,
    LeaveApplicationStatus.EXPIRED,
  ],
  [LeaveApplicationStatus.PARTIALLY_APPROVED]: [
    LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
    LeaveApplicationStatus.PENDING_HR_REVIEW,
    LeaveApplicationStatus.APPROVED,
    LeaveApplicationStatus.REJECTED,
    LeaveApplicationStatus.CANCELLED,
    LeaveApplicationStatus.WITHDRAWN,
  ],
  [LeaveApplicationStatus.APPROVED]: [
    LeaveApplicationStatus.CANCELLED,
    LeaveApplicationStatus.CANCELLATION_REQUESTED,
    LeaveApplicationStatus.REVOKED,
  ],
  [LeaveApplicationStatus.CANCELLATION_REQUESTED]: [
    LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
    LeaveApplicationStatus.CANCELLED,
    LeaveApplicationStatus.APPROVED,
  ],
  [LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL]: [
    LeaveApplicationStatus.CANCELLED,
    LeaveApplicationStatus.APPROVED,
  ],
  [LeaveApplicationStatus.REJECTED]: [],
  [LeaveApplicationStatus.CANCELLED]: [],
  [LeaveApplicationStatus.REVOKED]: [],
  [LeaveApplicationStatus.EXPIRED]: [],
  [LeaveApplicationStatus.WITHDRAWN]: [],
};

export function isValidLeaveTransition(
  fromStatus: LeaveApplicationStatus,
  toStatus: LeaveApplicationStatus,
): boolean {
  return ALLOWED_LEAVE_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

export function assertValidLeaveTransition(
  fromStatus: LeaveApplicationStatus,
  toStatus: LeaveApplicationStatus,
): void {
  if (!isValidLeaveTransition(fromStatus, toStatus)) {
    throw new ConflictError(
      `Invalid leave state transition from '${fromStatus}' to '${toStatus}'`,
      'INVALID_STATE_TRANSITION',
    );
  }
}

export async function transitionLeaveStatus(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    leaveApplicationId: string;
    fromStatus: LeaveApplicationStatus;
    toStatus: LeaveApplicationStatus;
    actorId: string | null;
    approvalStep?: number | null;
    currentStep?: number;
    comment?: string | null;
  },
) {
  assertValidLeaveTransition(params.fromStatus, params.toStatus);

  const updated = await tx.leaveApplication.update({
    where: { id: params.leaveApplicationId },
    data: {
      status: params.toStatus,
      ...(params.currentStep !== undefined ? { currentStep: params.currentStep } : {}),
    },
  });

  await tx.leaveApplicationHistory.create({
    data: {
      organizationId: params.organizationId,
      leaveApplicationId: params.leaveApplicationId,
      fromStatus: params.fromStatus,
      toStatus: params.toStatus,
      actorId: params.actorId,
      approvalStep: params.approvalStep ?? null,
      comment: params.comment ?? null,
    },
  });

  return updated;
}
