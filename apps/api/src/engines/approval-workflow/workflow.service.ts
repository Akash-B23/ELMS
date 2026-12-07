import {
  AccountStatus,
  ApprovalActionType,
  ApprovalAssignmentStatus,
  ApproverType,
  CommentVisibility,
  LeaveApplicationStatus,
  LeaveChangeRequestStatus,
  Prisma,
} from '@prisma/client';
import { ERROR_CODES, NOTIFICATION_EVENTS, type PendingStrategy } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../../modules/audit/audit.service.js';
import {
  consumeBalanceOnApproval,
  releaseReservedBalance,
  reverseLeaveConsumption,
} from '../balance-ledger/index.js';
import { dispatchNotification } from '../notification-engine/index.js';
import {
  resolveApproverUserIds,
  resolveDelegatedApprover,
  selectApprovalWorkflow,
} from './resolver.js';
import { transitionLeaveStatus } from './state-machine.js';
import type { WorkflowSnapshot, WorkflowStepSnapshot } from './types.js';

interface PolicySnapshotShape {
  pendingStrategy?: PendingStrategy;
  maxNegativeBalance?: number;
}

function pendingStatusForSteps(steps: WorkflowStepSnapshot[], isSubsequentStep: boolean): LeaveApplicationStatus {
  if (steps.some((s) => s.approverType === ApproverType.HR_ADMIN)) {
    return LeaveApplicationStatus.PENDING_HR_REVIEW;
  }
  if (isSubsequentStep) {
    return LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL;
  }
  if (
    steps.some(
      (s) =>
        s.approverType === ApproverType.REPORTING_MANAGER ||
        s.approverType === ApproverType.SECONDARY_MANAGER,
    )
  ) {
    return LeaveApplicationStatus.PENDING_MANAGER_APPROVAL;
  }
  return LeaveApplicationStatus.PENDING_APPROVAL;
}

export async function createAssignmentsForStepOrder(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    leaveApplicationId: string;
    leaveTypeId: string;
    applicant: { id: string; userId: string; departmentId: string };
    stepsForOrder: WorkflowStepSnapshot[];
    stepOrder: number;
    now: Date;
  },
) {
  const assignedSeen = new Set<string>();
  const createdAssignments = [];

  for (const step of params.stepsForOrder) {
    const candidateUserIds = await resolveApproverUserIds(
      tx,
      params.organizationId,
      params.applicant,
      step.approverType,
      step.approverRefId,
    );

    for (const candidateUserId of candidateUserIds) {
      const delegated = await resolveDelegatedApprover(
        tx,
        params.organizationId,
        candidateUserId,
        params.applicant.userId,
        params.leaveTypeId,
        params.now,
      );

      if (assignedSeen.has(delegated.assignedApproverId)) {
        continue;
      }
      assignedSeen.add(delegated.assignedApproverId);

      const dueAt =
        step.slaHours && step.slaHours > 0
          ? new Date(params.now.getTime() + step.slaHours * 3_600_000)
          : null;

      const row = await tx.approvalAssignment.create({
        data: {
          organizationId: params.organizationId,
          leaveApplicationId: params.leaveApplicationId,
          stepOrder: params.stepOrder,
          assignedApproverId: delegated.assignedApproverId,
          delegatedFromId: delegated.delegatedFromId,
          status: ApprovalAssignmentStatus.PENDING,
          dueAt,
        },
      });
      createdAssignments.push(row);
    }
  }

  if (createdAssignments.length === 0) {
    throw new BusinessRuleError('No eligible non-self approver could be assigned for this workflow step');
  }

  return createdAssignments;
}

export async function initializeWorkflowOnSubmit(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    leaveApplicationId: string;
    applicant: {
      id: string;
      userId: string;
      departmentId: string;
      locationId: string;
    };
    leaveTypeId: string;
    requestedUnits: number;
    policyWorkflowId?: string | null;
    actorId: string;
    now?: Date;
  },
) {
  const now = params.now ?? new Date();
  const snapshot = await selectApprovalWorkflow(tx, params.organizationId, {
    leaveTypeId: params.leaveTypeId,
    departmentId: params.applicant.departmentId,
    locationId: params.applicant.locationId,
    requestedUnits: params.requestedUnits,
    policyWorkflowId: params.policyWorkflowId ?? null,
  });

  await tx.leaveApplication.update({
    where: { id: params.leaveApplicationId },
    data: {
      workflowSnapshotJson: snapshot as unknown as Prisma.InputJsonValue,
    },
  });

  const orderedStepNumbers = Array.from(new Set(snapshot.steps.map((s) => s.stepOrder))).sort(
    (a, b) => a - b,
  );
  const firstStepOrder = orderedStepNumbers[0] ?? 1;
  const firstSteps = snapshot.steps.filter((s) => s.stepOrder === firstStepOrder);

  const assignments = await createAssignmentsForStepOrder(tx, {
    organizationId: params.organizationId,
    leaveApplicationId: params.leaveApplicationId,
    leaveTypeId: params.leaveTypeId,
    applicant: params.applicant,
    stepsForOrder: firstSteps,
    stepOrder: firstStepOrder,
    now,
  });

  const nextStatus = pendingStatusForSteps(firstSteps, false);

  await transitionLeaveStatus(tx, {
    organizationId: params.organizationId,
    leaveApplicationId: params.leaveApplicationId,
    fromStatus: LeaveApplicationStatus.SUBMITTED,
    toStatus: nextStatus,
    actorId: params.actorId,
    approvalStep: firstStepOrder,
    currentStep: firstStepOrder,
    comment: `Routed to ${snapshot.workflowName} (Step ${firstStepOrder})`,
  });

  return { snapshot, assignments, nextStatus };
}

export async function processApprovalDecision(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    assignmentId: string;
    actorUserId: string;
    action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO';
    comment?: string;
    idempotencyKey: string;
    allowOrgOverride?: boolean;
    requestId?: string;
  },
) {
  const existingAction = await tx.approvalAction.findUnique({
    where: {
      organizationId_idempotencyKey: {
        organizationId: params.organizationId,
        idempotencyKey: params.idempotencyKey,
      },
    },
  });
  if (existingAction) {
    return {
      replayed: true,
      assignmentId: existingAction.assignmentId,
      leaveApplicationId: existingAction.leaveApplicationId,
      action: existingAction.action,
    };
  }

  if (
    (params.action === 'REJECT' || params.action === 'REQUEST_INFO') &&
    (!params.comment || params.comment.trim().length < 3)
  ) {
    throw new BusinessRuleError(
      params.action === 'REJECT'
        ? 'A rejection reason (minimum 3 characters) is required'
        : 'A comment (minimum 3 characters) is required when requesting information',
    );
  }

  const lockedRows = await tx.$queryRaw<Array<{ id: string; status: string; leave_application_id: string }>>`
    SELECT id, status::text, leave_application_id
    FROM approval_assignments
    WHERE id = ${params.assignmentId}::uuid
      AND organization_id = ${params.organizationId}::uuid
    FOR UPDATE
  `;

  if (lockedRows.length === 0) {
    throw new NotFoundError('Approval assignment not found');
  }

  const assignment = await tx.approvalAssignment.findUniqueOrThrow({
    where: { id: params.assignmentId },
  });

  if (assignment.status !== ApprovalAssignmentStatus.PENDING) {
    throw new ConflictError(
      `Approval assignment has already been processed (${assignment.status})`,
      ERROR_CODES.CONFLICT,
    );
  }

  // Lock parent leave application row to serialize parallel/multi-step transitions
  await tx.$executeRaw`
    SELECT id FROM leave_applications
    WHERE id = ${assignment.leaveApplicationId}::uuid
      AND organization_id = ${params.organizationId}::uuid
    FOR UPDATE
  `;

  const leave = await tx.leaveApplication.findUniqueOrThrow({
    where: { id: assignment.leaveApplicationId },
    include: {
      employee: {
        select: { id: true, userId: true, departmentId: true, locationId: true },
      },
    },
  });

  // Non-negotiable self-approval block
  if (leave.employee.userId === params.actorUserId) {
    throw new ForbiddenError('Self-approval or self-rejection of your own leave application is strictly prohibited');
  }

  // Verify actor is assigned approver, active delegate, or authorized Super Admin override
  let authorized = assignment.assignedApproverId === params.actorUserId;
  if (!authorized) {
    const now = new Date();
    const dateOnly = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const activeDelegation = await tx.approvalDelegation.findFirst({
      where: {
        organizationId: params.organizationId,
        delegatorId: assignment.assignedApproverId,
        delegateId: params.actorUserId,
        isActive: true,
        startDate: { lte: dateOnly },
        endDate: { gte: dateOnly },
      },
    });
    if (activeDelegation) {
      const scope = activeDelegation.scopeJson as { leaveTypeIds?: string[] } | null;
      if (!scope?.leaveTypeIds?.length || scope.leaveTypeIds.includes(leave.leaveTypeId)) {
        authorized = true;
      }
    }
  }
  if (!authorized && !params.allowOrgOverride) {
    throw new ForbiddenError('You are not the assigned approver or active delegate for this request');
  }

  const now = new Date();
  const policySnapshot = (leave.policySnapshotJson ?? {}) as PolicySnapshotShape;
  const pendingStrategy: PendingStrategy = policySnapshot.pendingStrategy ?? 'RESERVE_ON_SUBMIT';
  const maxNegativeBalance = Number(policySnapshot.maxNegativeBalance ?? 0);
  const workflowSnapshot = (leave.workflowSnapshotJson ?? { steps: [] }) as unknown as WorkflowSnapshot;

  if (params.action === 'REQUEST_INFO') {
    const cleanComment = params.comment!.trim();
    await tx.approvalAction.create({
      data: {
        organizationId: params.organizationId,
        assignmentId: assignment.id,
        leaveApplicationId: leave.id,
        actorId: params.actorUserId,
        action: ApprovalActionType.REQUEST_INFO,
        comment: cleanComment,
        idempotencyKey: params.idempotencyKey,
      },
    });

    await tx.leaveApplicationComment.create({
      data: {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        authorId: params.actorUserId,
        visibility: CommentVisibility.ALL,
        body: cleanComment,
      },
    });

    await tx.leaveApplicationHistory.create({
      data: {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: leave.status,
        actorId: params.actorUserId,
        approvalStep: assignment.stepOrder,
        comment: `Information requested: ${cleanComment}`,
      },
    });

    await recordAuditLog(tx, {
      organizationId: params.organizationId,
      actorId: params.actorUserId,
      action: 'LEAVE_APPROVAL_INFO_REQUESTED',
      entityType: 'leave_application',
      entityId: leave.id,
      newValues: { assignmentId: assignment.id, comment: cleanComment },
      requestId: params.requestId,
    });

    return {
      replayed: false,
      assignmentId: assignment.id,
      leaveApplicationId: leave.id,
      action: ApprovalActionType.REQUEST_INFO,
      leaveStatus: leave.status,
      isCancellationDecision: leave.status === LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
      nextAssignedApproverIds: [] as string[],
    };
  }

  // Handle Cancellation Approval / Rejection when leave is CANCELLATION_PENDING_APPROVAL
  if (leave.status === LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL) {
    const cancelReq = await tx.leaveCancellationRequest.findFirst({
      where: {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        status: LeaveChangeRequestStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (params.action === 'REJECT') {
      const reason = params.comment!.trim();
      await tx.approvalAssignment.update({
        where: { id: assignment.id },
        data: { status: ApprovalAssignmentStatus.REJECTED, actedAt: now },
      });
      await tx.approvalAssignment.updateMany({
        where: {
          organizationId: params.organizationId,
          leaveApplicationId: leave.id,
          id: { not: assignment.id },
          status: ApprovalAssignmentStatus.PENDING,
        },
        data: { status: ApprovalAssignmentStatus.CANCELLED, actedAt: now },
      });
      await tx.approvalAction.create({
        data: {
          organizationId: params.organizationId,
          assignmentId: assignment.id,
          leaveApplicationId: leave.id,
          actorId: params.actorUserId,
          action: ApprovalActionType.REJECT,
          comment: reason,
          idempotencyKey: params.idempotencyKey,
        },
      });
      if (cancelReq) {
        await tx.leaveCancellationRequest.update({
          where: { id: cancelReq.id },
          data: {
            status: LeaveChangeRequestStatus.REJECTED,
            reviewedById: params.actorUserId,
            reviewComment: reason,
            reviewedAt: now,
          },
        });
      }
      await transitionLeaveStatus(tx, {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: LeaveApplicationStatus.APPROVED,
        actorId: params.actorUserId,
        approvalStep: assignment.stepOrder,
        comment: `Cancellation rejected: ${reason}`,
      });
      await recordAuditLog(tx, {
        organizationId: params.organizationId,
        actorId: params.actorUserId,
        action: 'LEAVE_CANCELLATION_REJECTED',
        entityType: 'leave_application',
        entityId: leave.id,
        oldValues: { status: leave.status },
        newValues: { status: LeaveApplicationStatus.APPROVED, reason },
        reason,
        requestId: params.requestId,
      });
      return {
        replayed: false,
        assignmentId: assignment.id,
        leaveApplicationId: leave.id,
        action: ApprovalActionType.REJECT,
        leaveStatus: LeaveApplicationStatus.APPROVED,
        isCancellationDecision: true,
        nextAssignedApproverIds: [] as string[],
      };
    }

    const cleanComment = params.comment?.trim() || null;
    await tx.approvalAssignment.update({
      where: { id: assignment.id },
      data: { status: ApprovalAssignmentStatus.APPROVED, actedAt: now },
    });
    await tx.approvalAssignment.updateMany({
      where: {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        id: { not: assignment.id },
        status: ApprovalAssignmentStatus.PENDING,
      },
      data: { status: ApprovalAssignmentStatus.CANCELLED, actedAt: now },
    });
    await tx.approvalAction.create({
      data: {
        organizationId: params.organizationId,
        assignmentId: assignment.id,
        leaveApplicationId: leave.id,
        actorId: params.actorUserId,
        action: ApprovalActionType.APPROVE,
        comment: cleanComment,
        idempotencyKey: params.idempotencyKey,
      },
    });
    if (cancelReq) {
      await tx.leaveCancellationRequest.update({
        where: { id: cancelReq.id },
        data: {
          status: LeaveChangeRequestStatus.APPROVED,
          reviewedById: params.actorUserId,
          reviewComment: cleanComment,
          reviewedAt: now,
        },
      });
    }
    await transitionLeaveStatus(tx, {
      organizationId: params.organizationId,
      leaveApplicationId: leave.id,
      fromStatus: leave.status,
      toStatus: LeaveApplicationStatus.CANCELLED,
      actorId: params.actorUserId,
      approvalStep: assignment.stepOrder,
      comment: cleanComment ? `Cancellation approved: ${cleanComment}` : 'Leave cancellation approved',
    });
    await reverseLeaveConsumption(tx, {
      organizationId: params.organizationId,
      leaveApplicationId: leave.id,
      actorId: params.actorUserId,
      idempotencyKey: params.idempotencyKey,
      reason: `Reversal on approved cancellation of ${leave.referenceNumber}`,
    });
    await recordAuditLog(tx, {
      organizationId: params.organizationId,
      actorId: params.actorUserId,
      action: 'LEAVE_CANCELLATION_APPROVED',
      entityType: 'leave_application',
      entityId: leave.id,
      oldValues: { status: leave.status },
      newValues: { status: LeaveApplicationStatus.CANCELLED, comment: cleanComment },
      reason: cleanComment,
      requestId: params.requestId,
    });
    return {
      replayed: false,
      assignmentId: assignment.id,
      leaveApplicationId: leave.id,
      action: ApprovalActionType.APPROVE,
      leaveStatus: LeaveApplicationStatus.CANCELLED,
      isCancellationDecision: true,
      nextAssignedApproverIds: [] as string[],
    };
  }

  if (params.action === 'REJECT') {
    const reason = params.comment!.trim();

    await tx.approvalAssignment.update({
      where: { id: assignment.id },
      data: {
        status: ApprovalAssignmentStatus.REJECTED,
        actedAt: now,
      },
    });

    await tx.approvalAssignment.updateMany({
      where: {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        id: { not: assignment.id },
        status: ApprovalAssignmentStatus.PENDING,
      },
      data: {
        status: ApprovalAssignmentStatus.CANCELLED,
        actedAt: now,
      },
    });

    await tx.approvalAction.create({
      data: {
        organizationId: params.organizationId,
        assignmentId: assignment.id,
        leaveApplicationId: leave.id,
        actorId: params.actorUserId,
        action: ApprovalActionType.REJECT,
        comment: reason,
        idempotencyKey: params.idempotencyKey,
      },
    });

    await transitionLeaveStatus(tx, {
      organizationId: params.organizationId,
      leaveApplicationId: leave.id,
      fromStatus: leave.status,
      toStatus: LeaveApplicationStatus.REJECTED,
      actorId: params.actorUserId,
      approvalStep: assignment.stepOrder,
      comment: `Rejected: ${reason}`,
    });

    if (pendingStrategy === 'RESERVE_ON_SUBMIT') {
      await releaseReservedBalance(tx, {
        organizationId: params.organizationId,
        employeeId: leave.employeeId,
        leaveTypeId: leave.leaveTypeId,
        leaveYear: leave.leaveYear,
        leaveApplicationId: leave.id,
        amount: Number(leave.deductibleUnits),
        idempotencyKey: `reject-release:${params.idempotencyKey}`,
        actorId: params.actorUserId,
        reason: `Release reservation on rejection of ${leave.referenceNumber}`,
      });
    }

    await recordAuditLog(tx, {
      organizationId: params.organizationId,
      actorId: params.actorUserId,
      action: 'LEAVE_APPROVAL_REJECTED',
      entityType: 'leave_application',
      entityId: leave.id,
      oldValues: { status: leave.status },
      newValues: { status: LeaveApplicationStatus.REJECTED, assignmentId: assignment.id, reason },
      reason,
      requestId: params.requestId,
    });

    return {
      replayed: false,
      assignmentId: assignment.id,
      leaveApplicationId: leave.id,
      action: ApprovalActionType.REJECT,
      leaveStatus: LeaveApplicationStatus.REJECTED,
      isCancellationDecision: false,
      nextAssignedApproverIds: [] as string[],
    };
  }

  // APPROVE
  const cleanComment = params.comment?.trim() || null;

  await tx.approvalAssignment.update({
    where: { id: assignment.id },
    data: {
      status: ApprovalAssignmentStatus.APPROVED,
      actedAt: now,
    },
  });

  await tx.approvalAction.create({
    data: {
      organizationId: params.organizationId,
      assignmentId: assignment.id,
      leaveApplicationId: leave.id,
      actorId: params.actorUserId,
      action: ApprovalActionType.APPROVE,
      comment: cleanComment,
      idempotencyKey: params.idempotencyKey,
    },
  });

  const remainingInStep = await tx.approvalAssignment.count({
    where: {
      organizationId: params.organizationId,
      leaveApplicationId: leave.id,
      stepOrder: assignment.stepOrder,
      status: ApprovalAssignmentStatus.PENDING,
    },
  });

  let finalLeaveStatus: LeaveApplicationStatus = leave.status;
  let nextAssignedApproverIds: string[] = [];

  if (remainingInStep > 0) {
    await tx.leaveApplicationHistory.create({
      data: {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: leave.status,
        actorId: params.actorUserId,
        approvalStep: assignment.stepOrder,
        comment: cleanComment
          ? `Step ${assignment.stepOrder} parallel approval recorded: ${cleanComment}`
          : `Step ${assignment.stepOrder} parallel approval recorded (${remainingInStep} pending)`,
      },
    });
  } else {
    const orderedSteps = Array.from(
      new Set((workflowSnapshot.steps ?? []).map((s) => s.stepOrder)),
    ).sort((a, b) => a - b);
    const nextStepOrder = orderedSteps.find((order) => order > assignment.stepOrder);

    if (nextStepOrder !== undefined) {
      const nextSteps = (workflowSnapshot.steps ?? []).filter((s) => s.stepOrder === nextStepOrder);
      const createdNext = await createAssignmentsForStepOrder(tx, {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        leaveTypeId: leave.leaveTypeId,
        applicant: leave.employee,
        stepsForOrder: nextSteps,
        stepOrder: nextStepOrder,
        now,
      });
      nextAssignedApproverIds = createdNext.map((a) => a.assignedApproverId);

      finalLeaveStatus = pendingStatusForSteps(nextSteps, true);
      await transitionLeaveStatus(tx, {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: finalLeaveStatus,
        actorId: params.actorUserId,
        approvalStep: assignment.stepOrder,
        currentStep: nextStepOrder,
        comment: cleanComment
          ? `Step ${assignment.stepOrder} approved (${cleanComment}); advanced to Step ${nextStepOrder}`
          : `Step ${assignment.stepOrder} approved; advanced to Step ${nextStepOrder}`,
      });
    } else {
      finalLeaveStatus = LeaveApplicationStatus.APPROVED;
      await transitionLeaveStatus(tx, {
        organizationId: params.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: LeaveApplicationStatus.APPROVED,
        actorId: params.actorUserId,
        approvalStep: assignment.stepOrder,
        comment: cleanComment ? `Final approval: ${cleanComment}` : 'Leave application approved',
      });

      await consumeBalanceOnApproval(tx, {
        organizationId: params.organizationId,
        employeeId: leave.employeeId,
        leaveTypeId: leave.leaveTypeId,
        leaveYear: leave.leaveYear,
        leaveApplicationId: leave.id,
        amount: Number(leave.deductibleUnits),
        pendingStrategy,
        maxNegativeBalance,
        idempotencyKey: params.idempotencyKey,
        actorId: params.actorUserId,
        referenceNumber: leave.referenceNumber,
      });
    }
  }

  await recordAuditLog(tx, {
    organizationId: params.organizationId,
    actorId: params.actorUserId,
    action: 'LEAVE_APPROVAL_APPROVED',
    entityType: 'leave_application',
    entityId: leave.id,
    oldValues: { status: leave.status, stepOrder: assignment.stepOrder },
    newValues: { status: finalLeaveStatus, assignmentId: assignment.id },
    reason: cleanComment,
    requestId: params.requestId,
  });

  return {
    replayed: false,
    assignmentId: assignment.id,
    leaveApplicationId: leave.id,
    action: ApprovalActionType.APPROVE,
    leaveStatus: finalLeaveStatus,
    isCancellationDecision: false,
    nextAssignedApproverIds,
  };
}

export async function reassignApprovalAssignment(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    assignmentId: string;
    newApproverUserId: string;
    actorUserId: string;
    reason: string;
    requestId?: string;
  },
) {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM approval_assignments
    WHERE id = ${params.assignmentId}::uuid
      AND organization_id = ${params.organizationId}::uuid
    FOR UPDATE
  `;
  if (locked.length === 0) {
    throw new NotFoundError('Approval assignment not found');
  }

  const oldAssignment = await tx.approvalAssignment.findUniqueOrThrow({
    where: { id: params.assignmentId },
    include: {
      leaveApplication: {
        include: { employee: { select: { userId: true } } },
      },
    },
  });

  if (oldAssignment.status !== ApprovalAssignmentStatus.PENDING) {
    throw new ConflictError('Only PENDING approval assignments can be reassigned');
  }

  if (params.newApproverUserId === oldAssignment.leaveApplication.employee.userId) {
    throw new BusinessRuleError('Cannot reassign approval to the leave applicant (self-approval prohibited)');
  }

  const targetUser = await tx.user.findFirst({
    where: {
      id: params.newApproverUserId,
      organizationId: params.organizationId,
      status: AccountStatus.ACTIVE,
      deletedAt: null,
    },
    select: { id: true, officialEmail: true },
  });
  if (!targetUser) {
    throw new NotFoundError('Target approver user is not active in this organization');
  }

  const now = new Date();
  await tx.approvalAssignment.update({
    where: { id: oldAssignment.id },
    data: {
      status: ApprovalAssignmentStatus.REASSIGNED,
      actedAt: now,
    },
  });

  await tx.approvalAction.create({
    data: {
      organizationId: params.organizationId,
      assignmentId: oldAssignment.id,
      leaveApplicationId: oldAssignment.leaveApplicationId,
      actorId: params.actorUserId,
      action: ApprovalActionType.REASSIGN,
      comment: `Reassigned to ${targetUser.officialEmail}: ${params.reason}`,
    },
  });

  const replacement = await tx.approvalAssignment.create({
    data: {
      organizationId: params.organizationId,
      leaveApplicationId: oldAssignment.leaveApplicationId,
      stepOrder: oldAssignment.stepOrder,
      assignedApproverId: params.newApproverUserId,
      status: ApprovalAssignmentStatus.PENDING,
      dueAt: oldAssignment.dueAt,
    },
  });

  await tx.leaveApplicationHistory.create({
    data: {
      organizationId: params.organizationId,
      leaveApplicationId: oldAssignment.leaveApplicationId,
      fromStatus: oldAssignment.leaveApplication.status,
      toStatus: oldAssignment.leaveApplication.status,
      actorId: params.actorUserId,
      approvalStep: oldAssignment.stepOrder,
      comment: `Approval reassigned to ${targetUser.officialEmail}: ${params.reason}`,
    },
  });

  await recordAuditLog(tx, {
    organizationId: params.organizationId,
    actorId: params.actorUserId,
    action: 'LEAVE_APPROVAL_REASSIGNED',
    entityType: 'approval_assignment',
    entityId: oldAssignment.id,
    oldValues: { assignedApproverId: oldAssignment.assignedApproverId, status: ApprovalAssignmentStatus.PENDING },
    newValues: {
      replacementAssignmentId: replacement.id,
      assignedApproverId: params.newApproverUserId,
      status: ApprovalAssignmentStatus.REASSIGNED,
    },
    reason: params.reason,
    requestId: params.requestId,
  });

  return { oldAssignmentId: oldAssignment.id, replacementAssignment: replacement };
}

export async function processOverdueSlaEscalations(
  organizationId?: string,
  actorUserId?: string,
) {
  const now = new Date();
  const overdueCandidates = await prisma.approvalAssignment.findMany({
    where: {
      ...(organizationId ? { organizationId } : {}),
      status: ApprovalAssignmentStatus.PENDING,
      dueAt: { not: null, lte: now },
    },
    select: { id: true, organizationId: true },
    take: 100,
  });

  let escalatedCount = 0;
  let autoApprovedCount = 0;
  const escalationNotifications: Array<{
    organizationId: string;
    assignmentId: string;
    leaveApplicationId: string;
    referenceNumber: string;
    applicantName: string;
    escalatedToId: string;
  }> = [];

  for (const candidate of overdueCandidates) {
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM approval_assignments
        WHERE id = ${candidate.id}::uuid
          AND status = 'PENDING'::"ApprovalAssignmentStatus"
          AND due_at IS NOT NULL
          AND due_at <= NOW()
        FOR UPDATE SKIP LOCKED
      `;
      if (locked.length === 0) return;

      const assignment = await tx.approvalAssignment.findUniqueOrThrow({
        where: { id: candidate.id },
        include: {
          leaveApplication: {
            include: {
              employee: {
                select: { id: true, userId: true, legalName: true, departmentId: true, locationId: true },
              },
            },
          },
        },
      });

      const snapshot = (assignment.leaveApplication.workflowSnapshotJson ?? {
        steps: [],
      }) as unknown as WorkflowSnapshot;
      const stepConfig = snapshot.steps.find((s) => s.stepOrder === assignment.stepOrder);
      const allowAutoApprove = Boolean(stepConfig?.allowAutoApproveOnTimeout);

      const targetType = stepConfig?.escalationTargetType ?? ApproverType.HR_ADMIN;
      const targetId = stepConfig?.escalationTargetId ?? null;

      let resolvedTargets = await resolveApproverUserIds(
        tx,
        assignment.organizationId,
        assignment.leaveApplication.employee,
        targetType,
        targetId,
      );
      // Avoid escalating back to the exact same stalled approver if another exists
      if (
        resolvedTargets.length > 0 &&
        resolvedTargets[0] === assignment.assignedApproverId &&
        targetType !== ApproverType.HR_ADMIN
      ) {
        resolvedTargets = await resolveApproverUserIds(
          tx,
          assignment.organizationId,
          assignment.leaveApplication.employee,
          ApproverType.HR_ADMIN,
          null,
        );
      }

      const escalatedToId = resolvedTargets[0] ?? null;

      if (allowAutoApprove) {
        const systemActorId = actorUserId ?? escalatedToId ?? assignment.assignedApproverId;
        if (systemActorId !== assignment.leaveApplication.employee.userId) {
          const decision = await processApprovalDecision(tx, {
            organizationId: assignment.organizationId,
            assignmentId: assignment.id,
            actorUserId: systemActorId,
            action: 'APPROVE',
            comment: 'Auto-approved upon SLA timeout per workflow configuration',
            idempotencyKey: `sla-auto-approve:${assignment.id}`,
            allowOrgOverride: true,
          });

          await tx.approvalEscalation.create({
            data: {
              organizationId: assignment.organizationId,
              assignmentId: assignment.id,
              leaveApplicationId: assignment.leaveApplicationId,
              escalatedFromId: assignment.assignedApproverId,
              escalatedToId: systemActorId,
              reason: `SLA timeout exceeded (${stepConfig?.slaHours ?? 0}h); auto-approved`,
              autoApproved: true,
            },
          });

          if (!decision.replayed) autoApprovedCount += 1;
          return;
        }
      }

      await tx.approvalAssignment.update({
        where: { id: assignment.id },
        data: {
          status: ApprovalAssignmentStatus.ESCALATED,
          actedAt: now,
        },
      });

      await tx.approvalAction.create({
        data: {
          organizationId: assignment.organizationId,
          assignmentId: assignment.id,
          leaveApplicationId: assignment.leaveApplicationId,
          actorId: actorUserId ?? escalatedToId ?? assignment.assignedApproverId,
          action: ApprovalActionType.ESCALATE,
          comment: 'SLA deadline exceeded; escalated without auto-approval',
        },
      });

      await tx.approvalEscalation.create({
        data: {
          organizationId: assignment.organizationId,
          assignmentId: assignment.id,
          leaveApplicationId: assignment.leaveApplicationId,
          escalatedFromId: assignment.assignedApproverId,
          escalatedToId,
          reason: `SLA timeout exceeded (${stepConfig?.slaHours ?? 0}h)`,
          autoApproved: false,
        },
      });

      if (escalatedToId) {
        await tx.approvalAssignment.create({
          data: {
            organizationId: assignment.organizationId,
            leaveApplicationId: assignment.leaveApplicationId,
            stepOrder: assignment.stepOrder,
            assignedApproverId: escalatedToId,
            status: ApprovalAssignmentStatus.PENDING,
            dueAt: null,
          },
        });
      }

      await tx.leaveApplicationHistory.create({
        data: {
          organizationId: assignment.organizationId,
          leaveApplicationId: assignment.leaveApplicationId,
          fromStatus: assignment.leaveApplication.status,
          toStatus: assignment.leaveApplication.status,
          actorId: actorUserId ?? null,
          approvalStep: assignment.stepOrder,
          comment: 'Approval escalated due to SLA timeout',
        },
      });

      await recordAuditLog(tx, {
        organizationId: assignment.organizationId,
        actorId: actorUserId ?? null,
        action: 'LEAVE_APPROVAL_SLA_ESCALATED',
        entityType: 'approval_assignment',
        entityId: assignment.id,
        newValues: {
          leaveApplicationId: assignment.leaveApplicationId,
          escalatedFromId: assignment.assignedApproverId,
          escalatedToId,
          autoApproved: false,
        },
      });

      escalatedCount += 1;
      if (escalatedToId) {
        escalationNotifications.push({
          organizationId: assignment.organizationId,
          assignmentId: assignment.id,
          leaveApplicationId: assignment.leaveApplicationId,
          referenceNumber: assignment.leaveApplication.referenceNumber,
          applicantName: assignment.leaveApplication.employee.legalName,
          escalatedToId,
        });
      }
    });
  }

  for (const note of escalationNotifications) {
    const targetUser = await prisma.user.findUnique({
      where: { id: note.escalatedToId },
      select: {
        id: true,
        officialEmail: true,
        employeeProfile: { select: { legalName: true } },
      },
    });
    if (targetUser) {
      await dispatchNotification({
        organizationId: note.organizationId,
        eventKey: NOTIFICATION_EVENTS.APPROVAL_ESCALATED,
        dedupeKey: `sla-escalated:${note.assignmentId}:${targetUser.id}`,
        recipient: {
          userId: targetUser.id,
          email: targetUser.officialEmail,
          name: targetUser.employeeProfile?.legalName ?? targetUser.officialEmail,
        },
        variables: {
          referenceNumber: note.referenceNumber,
          applicantName: note.applicantName,
        },
        entityType: 'leave_application',
        entityId: note.leaveApplicationId,
      });
    }
  }

  return { checkedCount: overdueCandidates.length, escalatedCount, autoApprovedCount };
}
