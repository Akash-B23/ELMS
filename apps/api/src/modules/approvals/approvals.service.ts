import {
  AccountStatus,
  ApprovalAssignmentStatus,
  DataScope,
  LeaveApplicationStatus,
  Prisma,
} from '@prisma/client';
import { NOTIFICATION_EVENTS, PERMISSIONS, SYSTEM_ROLES } from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { buildEmployeeScopeFilter, canReadSensitiveForEmployee } from '../../utils/scope.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { dateToIsoUtc } from '../../engines/leave-calculation/index.js';
import {
  processApprovalDecision,
  processOverdueSlaEscalations,
  reassignApprovalAssignment,
} from '../../engines/approval-workflow/index.js';
import {
  dispatchManyNotifications,
  dispatchNotification,
} from '../../engines/notification-engine/index.js';
import type {
  createDelegationSchema,
  listApprovalsQuerySchema,
  reassignApprovalSchema,
  updateDelegationSchema,
} from './approvals.schema.js';

function serializeAssignment(item: any, canReadSensitive: boolean) {
  const leave = item.leaveApplication;
  const now = Date.now();
  const isOverdue = item.dueAt ? new Date(item.dueAt).getTime() <= now : false;

  return {
    id: item.id,
    stepOrder: item.stepOrder,
    status: item.status,
    dueAt: item.dueAt,
    actedAt: item.actedAt,
    createdAt: item.createdAt,
    isOverdue,
    assignedApprover: item.assignedApprover,
    delegatedFrom: item.delegatedFrom,
    leaveApplication: {
      id: leave.id,
      referenceNumber: leave.referenceNumber,
      leaveYear: leave.leaveYear,
      startDate: dateToIsoUtc(leave.startDate),
      endDate: dateToIsoUtc(leave.endDate),
      startHalf: leave.startHalf,
      endHalf: leave.endHalf,
      workingDays: Number(leave.workingDays),
      requestedUnits: Number(leave.requestedUnits),
      deductibleUnits: Number(leave.deductibleUnits),
      calendarDays: leave.calendarDays,
      weekendDays: leave.weekendDays,
      holidayDays: leave.holidayDays,
      sandwichDays: leave.sandwichDays,
      status: leave.status,
      currentStep: leave.currentStep,
      submittedAt: leave.submittedAt,
      reason: canReadSensitive ? leave.reason : '[Restricted]',
      employee: leave.employee,
      leaveType: leave.leaveType,
      days: leave.days?.map((d: any) => ({
        date: dateToIsoUtc(d.date),
        dayType: d.dayType,
        unitValue: Number(d.unitValue),
      })),
      attachments: canReadSensitive ? leave.attachments : [],
      comments: leave.comments ?? [],
      history: leave.history ?? [],
    },
  };
}

export async function listPendingApprovals(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listApprovalsQuerySchema>,
) {
  const now = new Date();
  const dateOnly = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const activeDelegationsToMe = await prisma.approvalDelegation.findMany({
    where: {
      organizationId: auth.organizationId,
      delegateId: auth.userId,
      isActive: true,
      startDate: { lte: dateOnly },
      endDate: { gte: dateOnly },
    },
    select: { delegatorId: true },
  });
  const delegatorIds = activeDelegationsToMe.map((d) => d.delegatorId);

  const showAllOrg = query.includeAll && scope === DataScope.ORGANIZATION;

  const where: Prisma.ApprovalAssignmentWhereInput = {
    organizationId: auth.organizationId,
    status: ApprovalAssignmentStatus.PENDING,
    ...(showAllOrg
      ? {}
      : {
          assignedApproverId: { in: [auth.userId, ...delegatorIds] },
        }),
    leaveApplication: {
      status: {
        notIn: [
          LeaveApplicationStatus.REJECTED,
          LeaveApplicationStatus.CANCELLED,
          LeaveApplicationStatus.WITHDRAWN,
          LeaveApplicationStatus.REVOKED,
          LeaveApplicationStatus.EXPIRED,
          LeaveApplicationStatus.APPROVED,
        ],
      },
      ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
      ...(query.search
        ? {
            OR: [
              { referenceNumber: { contains: query.search, mode: 'insensitive' } },
              { employee: { legalName: { contains: query.search, mode: 'insensitive' } } },
              { employee: { employeeId: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    },
  };

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    prisma.approvalAssignment.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      include: {
        assignedApprover: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
        delegatedFrom: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
        leaveApplication: {
          include: {
            leaveType: {
              select: { id: true, code: true, name: true, displayColor: true, isPaid: true },
            },
            employee: {
              select: {
                id: true,
                employeeId: true,
                legalName: true,
                preferredName: true,
                officialEmail: true,
                departmentId: true,
                locationId: true,
                department: { select: { id: true, name: true, code: true } },
                location: { select: { id: true, name: true, code: true } },
              },
            },
            days: { orderBy: { date: 'asc' } },
            attachments: {
              select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true },
            },
            comments: {
              include: {
                author: {
                  select: {
                    id: true,
                    officialEmail: true,
                    employeeProfile: { select: { legalName: true, employeeId: true } },
                  },
                },
              },
              orderBy: { createdAt: 'asc' },
            },
            history: {
              include: { actor: { select: { id: true, officialEmail: true } } },
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
    }),
    prisma.approvalAssignment.count({ where }),
  ]);

  return {
    items: items.map((item) =>
      serializeAssignment(item, canReadSensitiveForEmployee(auth, item.leaveApplication.employee)),
    ),
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function listApprovalHistory(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listApprovalsQuerySchema>,
) {
  const showAllOrg = query.includeAll && scope === DataScope.ORGANIZATION;
  const where: Prisma.ApprovalActionWhereInput = {
    organizationId: auth.organizationId,
    ...(showAllOrg ? {} : { actorId: auth.userId }),
    ...(query.search
      ? {
          leaveApplication: {
            OR: [
              { referenceNumber: { contains: query.search, mode: 'insensitive' } },
              { employee: { legalName: { contains: query.search, mode: 'insensitive' } } },
            ],
          },
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    prisma.approvalAction.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
      include: {
        actor: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
        leaveApplication: {
          select: {
            id: true,
            referenceNumber: true,
            startDate: true,
            endDate: true,
            deductibleUnits: true,
            status: true,
            leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
            employee: { select: { id: true, employeeId: true, legalName: true } },
          },
        },
      },
    }),
    prisma.approvalAction.count({ where }),
  ]);

  return {
    items: items.map((a) => ({
      ...a,
      leaveApplication: {
        ...a.leaveApplication,
        startDate: dateToIsoUtc(a.leaveApplication.startDate),
        endDate: dateToIsoUtc(a.leaveApplication.endDate),
        deductibleUnits: Number(a.leaveApplication.deductibleUnits),
      },
    })),
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function decideApproval(
  auth: AuthContext,
  assignmentId: string,
  action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO',
  comment: string | undefined,
  idempotencyKey: string,
  meta: { requestId?: string },
) {
  const isSuperAdmin = auth.roles.includes(SYSTEM_ROLES.SUPER_ADMIN);
  const allowOrgOverride = isSuperAdmin && auth.permissions[PERMISSIONS.LEAVE_APPROVE] === DataScope.ORGANIZATION;

  const result = await prisma.$transaction((tx) =>
    processApprovalDecision(tx, {
      organizationId: auth.organizationId,
      assignmentId,
      actorUserId: auth.userId,
      action,
      comment,
      idempotencyKey,
      allowOrgOverride,
      requestId: meta.requestId,
    }),
  );

  if (!result.replayed) {
    const leave = await prisma.leaveApplication.findUnique({
      where: { id: result.leaveApplicationId },
      include: {
        leaveType: { select: { name: true } },
        employee: { select: { userId: true, legalName: true, officialEmail: true } },
      },
    });
    const actor = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { officialEmail: true, employeeProfile: { select: { legalName: true } } },
    });
    const actorName = actor?.employeeProfile?.legalName ?? actor?.officialEmail ?? 'Approver';

    if (leave) {
      const startIso = dateToIsoUtc(leave.startDate);
      const endIso = dateToIsoUtc(leave.endDate);
      const recipient = {
        userId: leave.employee.userId,
        email: leave.employee.officialEmail,
        name: leave.employee.legalName,
      };

      if (action === 'REQUEST_INFO') {
        await dispatchNotification({
          organizationId: auth.organizationId,
          eventKey: NOTIFICATION_EVENTS.LEAVE_INFO_REQUESTED,
          dedupeKey: `info-req:${assignmentId}:${idempotencyKey}`,
          recipient,
          variables: {
            referenceNumber: leave.referenceNumber,
            actorName,
            comment: comment ?? '',
          },
          entityType: 'leave_application',
          entityId: leave.id,
        });
      } else if (result.isCancellationDecision) {
        await dispatchNotification({
          organizationId: auth.organizationId,
          eventKey: NOTIFICATION_EVENTS.CANCELLATION_DECISION,
          dedupeKey: `cancel-decision:${assignmentId}:${idempotencyKey}`,
          recipient,
          variables: {
            referenceNumber: leave.referenceNumber,
            startDate: startIso,
            endDate: endIso,
            decision: action === 'APPROVE' ? 'approved' : 'rejected',
            comment: comment ?? '',
          },
          entityType: 'leave_application',
          entityId: leave.id,
        });
      } else if (result.leaveStatus === LeaveApplicationStatus.APPROVED) {
        await dispatchNotification({
          organizationId: auth.organizationId,
          eventKey: NOTIFICATION_EVENTS.LEAVE_APPROVED,
          dedupeKey: `leave-approved:${leave.id}:${idempotencyKey}`,
          recipient,
          variables: {
            referenceNumber: leave.referenceNumber,
            leaveTypeName: leave.leaveType.name,
            startDate: startIso,
            endDate: endIso,
            deductibleUnits: Number(leave.deductibleUnits),
          },
          entityType: 'leave_application',
          entityId: leave.id,
        });
      } else if (result.leaveStatus === LeaveApplicationStatus.REJECTED) {
        await dispatchNotification({
          organizationId: auth.organizationId,
          eventKey: NOTIFICATION_EVENTS.LEAVE_REJECTED,
          dedupeKey: `leave-rejected:${leave.id}:${idempotencyKey}`,
          recipient,
          variables: {
            referenceNumber: leave.referenceNumber,
            leaveTypeName: leave.leaveType.name,
            startDate: startIso,
            endDate: endIso,
            reason: comment ?? 'Rejected by approver',
          },
          entityType: 'leave_application',
          entityId: leave.id,
        });
      }

      if (result.nextAssignedApproverIds && result.nextAssignedApproverIds.length > 0) {
        const nextApprovers = await prisma.user.findMany({
          where: { id: { in: result.nextAssignedApproverIds } },
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true } },
          },
        });
        await dispatchManyNotifications(
          nextApprovers.map((u) => ({
            organizationId: auth.organizationId,
            eventKey: NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
            dedupeKey: `approval-required:${leave.id}:step:${u.id}:${idempotencyKey}`,
            recipient: {
              userId: u.id,
              email: u.officialEmail,
              name: u.employeeProfile?.legalName ?? u.officialEmail,
            },
            variables: {
              referenceNumber: leave.referenceNumber,
              applicantName: leave.employee.legalName,
              leaveTypeName: leave.leaveType.name,
              startDate: startIso,
              endDate: endIso,
              deductibleUnits: Number(leave.deductibleUnits),
            },
            entityType: 'leave_application',
            entityId: leave.id,
          })),
        );
      }
    }
  }

  return result;
}

export async function reassignApproval(
  auth: AuthContext,
  assignmentId: string,
  input: z.infer<typeof reassignApprovalSchema>,
  meta: { requestId?: string },
) {
  const result = await prisma.$transaction((tx) =>
    reassignApprovalAssignment(tx, {
      organizationId: auth.organizationId,
      assignmentId,
      newApproverUserId: input.newApproverUserId,
      actorUserId: auth.userId,
      reason: input.reason,
      requestId: meta.requestId,
    }),
  );

  const replacement = result.replacementAssignment;
  const [targetUser, leave] = await Promise.all([
    prisma.user.findUnique({
      where: { id: replacement.assignedApproverId },
      select: { id: true, officialEmail: true, employeeProfile: { select: { legalName: true } } },
    }),
    prisma.leaveApplication.findUnique({
      where: { id: replacement.leaveApplicationId },
      include: {
        leaveType: { select: { name: true } },
        employee: { select: { legalName: true } },
      },
    }),
  ]);
  if (targetUser && leave) {
    await dispatchNotification({
      organizationId: auth.organizationId,
      eventKey: NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
      dedupeKey: `approval-reassigned:${replacement.id}`,
      recipient: {
        userId: targetUser.id,
        email: targetUser.officialEmail,
        name: targetUser.employeeProfile?.legalName ?? targetUser.officialEmail,
      },
      variables: {
        referenceNumber: leave.referenceNumber,
        applicantName: leave.employee.legalName,
        leaveTypeName: leave.leaveType.name,
        startDate: dateToIsoUtc(leave.startDate),
        endDate: dateToIsoUtc(leave.endDate),
        deductibleUnits: Number(leave.deductibleUnits),
      },
      entityType: 'leave_application',
      entityId: leave.id,
    });
  }

  return result;
}

export async function triggerSlaEscalationJob(auth: AuthContext) {
  return processOverdueSlaEscalations(auth.organizationId, auth.userId);
}

export async function listApproverDirectory(organizationId: string) {
  const users = await prisma.user.findMany({
    where: {
      organizationId,
      status: AccountStatus.ACTIVE,
      deletedAt: null,
    },
    select: {
      id: true,
      officialEmail: true,
      employeeProfile: {
        select: {
          id: true,
          employeeId: true,
          legalName: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
        },
      },
    },
    orderBy: { officialEmail: 'asc' },
  });

  return users.map((u) => ({
    userId: u.id,
    officialEmail: u.officialEmail,
    employeeProfileId: u.employeeProfile?.id ?? null,
    employeeId: u.employeeProfile?.employeeId ?? null,
    legalName: u.employeeProfile?.legalName ?? u.officialEmail,
    departmentName: u.employeeProfile?.department?.name ?? null,
    designationName: u.employeeProfile?.designation?.name ?? null,
  }));
}

export async function getTeamOverview(auth: AuthContext, scope: DataScope) {
  const effectiveScope =
    scope === DataScope.SELF ? DataScope.TEAM : scope;
  const empFilter = buildEmployeeScopeFilter(auth, effectiveScope);
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayDate = new Date(`${todayIso}T00:00:00.000Z`);
  const next14Date = new Date(todayDate.getTime() + 14 * 86_400_000);
  const currentYear = todayDate.getUTCFullYear();

  const members = await prisma.employeeProfile.findMany({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      AND: [empFilter],
      ...(auth.employeeProfileId ? { id: { not: auth.employeeProfileId } } : {}),
    },
    include: {
      department: { select: { id: true, name: true, code: true } },
      designation: { select: { id: true, name: true } },
      location: { select: { id: true, name: true } },
      balanceAccounts: {
        where: { leaveYear: currentYear },
        include: {
          leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        },
      },
    },
    orderBy: { legalName: 'asc' },
  });

  const memberIds = members.map((m) => m.id);

  const [todayLeaves, upcomingLeaves, pendingCount] = await Promise.all([
    memberIds.length
      ? prisma.leaveApplication.findMany({
          where: {
            organizationId: auth.organizationId,
            employeeId: { in: memberIds },
            status: LeaveApplicationStatus.APPROVED,
            startDate: { lte: todayDate },
            endDate: { gte: todayDate },
          },
          include: {
            leaveType: { select: { code: true, name: true, displayColor: true } },
          },
        })
      : [],
    memberIds.length
      ? prisma.leaveApplication.findMany({
          where: {
            organizationId: auth.organizationId,
            employeeId: { in: memberIds },
            status: {
              in: [
                LeaveApplicationStatus.APPROVED,
                LeaveApplicationStatus.PENDING_APPROVAL,
                LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
                LeaveApplicationStatus.PENDING_HR_REVIEW,
                LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
              ],
            },
            endDate: { gte: todayDate },
            startDate: { lte: next14Date },
          },
          include: {
            employee: { select: { id: true, employeeId: true, legalName: true } },
            leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
          },
          orderBy: { startDate: 'asc' },
        })
      : [],
    prisma.approvalAssignment.count({
      where: {
        organizationId: auth.organizationId,
        assignedApproverId: auth.userId,
        status: ApprovalAssignmentStatus.PENDING,
      },
    }),
  ]);

  const onLeaveMap = new Map(todayLeaves.map((l) => [l.employeeId, l]));

  return {
    summary: {
      teamCount: members.length,
      onLeaveTodayCount: todayLeaves.length,
      upcomingLeavesCount: upcomingLeaves.length,
      pendingApprovalsCount: pendingCount,
    },
    members: members.map((m) => {
      const activeLeave = onLeaveMap.get(m.id);
      return {
        id: m.id,
        employeeId: m.employeeId,
        legalName: m.legalName,
        officialEmail: m.officialEmail,
        employmentStatus: m.employmentStatus,
        department: m.department,
        designation: m.designation,
        location: m.location,
        onLeaveToday: Boolean(activeLeave),
        activeLeave: activeLeave
          ? {
              referenceNumber: activeLeave.referenceNumber,
              leaveType: activeLeave.leaveType,
              startDate: dateToIsoUtc(activeLeave.startDate),
              endDate: dateToIsoUtc(activeLeave.endDate),
            }
          : null,
        balances: m.balanceAccounts.map((b) => ({
          leaveType: b.leaveType,
          availableBalance: Number(b.availableBalance),
          pendingReserved: Number(b.pendingReserved),
          consumed: Number(b.consumed),
        })),
      };
    }),
    upcomingLeaves: upcomingLeaves.map((l) => ({
      id: l.id,
      referenceNumber: l.referenceNumber,
      startDate: dateToIsoUtc(l.startDate),
      endDate: dateToIsoUtc(l.endDate),
      deductibleUnits: Number(l.deductibleUnits),
      status: l.status,
      employee: l.employee,
      leaveType: l.leaveType,
    })),
  };
}

// --- Delegations CRUD ---

export async function listDelegations(auth: AuthContext, scope: DataScope) {
  const isOrg = scope === DataScope.ORGANIZATION;
  const rows = await prisma.approvalDelegation.findMany({
    where: {
      organizationId: auth.organizationId,
      ...(isOrg
        ? {}
        : {
            OR: [{ delegatorId: auth.userId }, { delegateId: auth.userId }],
          }),
    },
    orderBy: [{ isActive: 'desc' }, { startDate: 'desc' }],
    include: {
      delegator: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
      delegate: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
    },
  });

  return rows.map((r) => ({
    ...r,
    startDate: dateToIsoUtc(r.startDate),
    endDate: dateToIsoUtc(r.endDate),
  }));
}

export async function createDelegation(
  auth: AuthContext,
  scope: DataScope,
  input: z.infer<typeof createDelegationSchema>,
  meta: { requestId?: string },
) {
  const delegatorId =
    input.delegatorId && scope === DataScope.ORGANIZATION ? input.delegatorId : auth.userId;

  if (input.delegatorId && input.delegatorId !== auth.userId && scope !== DataScope.ORGANIZATION) {
    throw new ForbiddenError('You can only create approval delegations for yourself');
  }
  if (delegatorId === input.delegateId) {
    throw new BusinessRuleError('You cannot delegate approvals to yourself');
  }
  if (input.endDate < input.startDate) {
    throw new BusinessRuleError('Delegation end date must be on or after start date');
  }

  const [delegator, delegate] = await Promise.all([
    prisma.user.findFirst({
      where: { id: delegatorId, organizationId: auth.organizationId, status: AccountStatus.ACTIVE, deletedAt: null },
      select: { id: true },
    }),
    prisma.user.findFirst({
      where: { id: input.delegateId, organizationId: auth.organizationId, status: AccountStatus.ACTIVE, deletedAt: null },
      select: { id: true },
    }),
  ]);
  if (!delegator || !delegate) {
    throw new NotFoundError('Delegator or delegate user not found as active user in organization');
  }

  if (input.leaveTypeIds?.length) {
    const validTypes = await prisma.leaveType.count({
      where: {
        organizationId: auth.organizationId,
        id: { in: input.leaveTypeIds },
        deletedAt: null,
      },
    });
    if (validTypes !== new Set(input.leaveTypeIds).size) {
      throw new BusinessRuleError('One or more scoped leave types do not belong to your organization');
    }
  }

  const delegation = await prisma.$transaction(async (tx) => {
    const created = await tx.approvalDelegation.create({
      data: {
        organizationId: auth.organizationId,
        delegatorId,
        delegateId: input.delegateId,
        startDate: new Date(`${input.startDate}T00:00:00.000Z`),
        endDate: new Date(`${input.endDate}T00:00:00.000Z`),
        scopeJson: input.leaveTypeIds?.length
          ? ({ leaveTypeIds: input.leaveTypeIds } as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        reason: input.reason ?? null,
        isActive: true,
        createdById: auth.userId,
      },
      include: {
        delegator: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
        delegate: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPROVAL_DELEGATION_CREATED',
      entityType: 'approval_delegation',
      entityId: created.id,
      newValues: {
        delegatorId,
        delegateId: input.delegateId,
        startDate: input.startDate,
        endDate: input.endDate,
      },
      reason: input.reason ?? null,
      requestId: meta.requestId,
    });

    return {
      ...created,
      startDate: dateToIsoUtc(created.startDate),
      endDate: dateToIsoUtc(created.endDate),
    };
  });

  await dispatchNotification({
    organizationId: auth.organizationId,
    eventKey: NOTIFICATION_EVENTS.DELEGATION_UPDATED,
    dedupeKey: `delegation-created:${delegation.id}`,
    recipient: {
      userId: delegation.delegate.id,
      email: delegation.delegate.officialEmail,
      name: delegation.delegate.employeeProfile?.legalName ?? delegation.delegate.officialEmail,
    },
    variables: {
      actorName: delegation.delegator.employeeProfile?.legalName ?? delegation.delegator.officialEmail,
      startDate: delegation.startDate,
      endDate: delegation.endDate,
    },
    entityType: 'approval_delegation',
    entityId: delegation.id,
  });

  return delegation;
}

export async function updateDelegation(
  auth: AuthContext,
  scope: DataScope,
  delegationId: string,
  input: z.infer<typeof updateDelegationSchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.approvalDelegation.findFirst({
    where: { id: delegationId, organizationId: auth.organizationId },
  });
  if (!existing) throw new NotFoundError('Approval delegation not found');
  if (existing.delegatorId !== auth.userId && scope !== DataScope.ORGANIZATION) {
    throw new ForbiddenError('You can only modify your own approval delegations');
  }

  const nextStart = input.startDate ?? dateToIsoUtc(existing.startDate);
  const nextEnd = input.endDate ?? dateToIsoUtc(existing.endDate);
  if (nextEnd < nextStart) {
    throw new BusinessRuleError('Delegation end date must be on or after start date');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.approvalDelegation.update({
      where: { id: existing.id },
      data: {
        ...(input.startDate ? { startDate: new Date(`${input.startDate}T00:00:00.000Z`) } : {}),
        ...(input.endDate ? { endDate: new Date(`${input.endDate}T00:00:00.000Z`) } : {}),
        ...(input.leaveTypeIds !== undefined
          ? {
              scopeJson: input.leaveTypeIds.length
                ? ({ leaveTypeIds: input.leaveTypeIds } as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            }
          : {}),
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: {
        delegator: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
        delegate: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPROVAL_DELEGATION_UPDATED',
      entityType: 'approval_delegation',
      entityId: updated.id,
      oldValues: { isActive: existing.isActive },
      newValues: { isActive: updated.isActive },
      requestId: meta.requestId,
    });

    return {
      ...updated,
      startDate: dateToIsoUtc(updated.startDate),
      endDate: dateToIsoUtc(updated.endDate),
    };
  });
}

export async function revokeDelegation(
  auth: AuthContext,
  scope: DataScope,
  delegationId: string,
  meta: { requestId?: string },
) {
  return updateDelegation(auth, scope, delegationId, { isActive: false }, meta);
}
