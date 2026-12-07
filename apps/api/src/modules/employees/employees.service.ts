import {
  AccountStatus,
  ApprovalAssignmentStatus,
  DataScope,
  EmploymentStatus,
  EncashmentStatus,
  LeaveApplicationStatus,
  Prisma,
  RelationshipType,
  TokenPurpose,
} from '@prisma/client';
import {
  ERROR_CODES,
  NOTIFICATION_EVENTS,
  SYSTEM_ROLES,
  TERMINAL_OR_INACTIVE_LEAVE_STATUSES,
  type PendingStrategy,
} from '@elms/shared';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { generateRandomToken, sha256 } from '../../utils/crypto.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { resolveEffectivePolicyVersion } from '../policies/policies.resolver.js';
import { checkReportingCycle } from '../../engines/approval-workflow/resolver.js';
import { reassignApprovalAssignment } from '../../engines/approval-workflow/workflow.service.js';
import {
  initializeProratedBalancesForEmployee,
  releaseReservedBalance,
  reverseLeaveConsumption,
} from '../../engines/balance-ledger/index.js';
import {
  dateToIsoUtc,
  getTodayIsoInTimezone,
  zonedDateTimeToUtcMs,
} from '../../engines/leave-calculation/index.js';
import { dispatchNotification } from '../../engines/notification-engine/index.js';
import type {
  createEmployeeSchema,
  listEmployeesQuerySchema,
  offboardEmployeeSchema,
  rehireEmployeeSchema,
  transferEmployeeSchema,
  updateEmployeeSchema,
} from './employees.schema.js';

function buildScopeFilter(auth: AuthContext, scope: DataScope): Prisma.EmployeeProfileWhereInput {
  switch (scope) {
    case DataScope.ORGANIZATION:
      return {};
    case DataScope.LOCATION:
      return auth.locationId ? { locationId: auth.locationId } : { userId: auth.userId };
    case DataScope.DEPARTMENT:
      return auth.departmentId ? { departmentId: auth.departmentId } : { userId: auth.userId };
    case DataScope.TEAM:
      return auth.employeeProfileId
        ? {
            OR: [
              { id: auth.employeeProfileId },
              {
                managers: {
                  some: {
                    managerId: auth.employeeProfileId,
                    OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }],
                  },
                },
              },
            ],
          }
        : { userId: auth.userId };
    case DataScope.SELF:
    default:
      return { userId: auth.userId };
  }
}

function dayBeforeUtc(date: Date): Date {
  return new Date(date.getTime() - 86_400_000);
}

export async function listEmployees(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listEmployeesQuerySchema>,
) {
  const scopeFilter = buildScopeFilter(auth, scope);
  const where: Prisma.EmployeeProfileWhereInput = {
    organizationId: auth.organizationId,
    deletedAt: null,
    AND: [
      scopeFilter,
      ...(query.departmentId ? [{ departmentId: query.departmentId }] : []),
      ...(query.locationId ? [{ locationId: query.locationId }] : []),
      ...(query.employmentTypeId ? [{ employmentTypeId: query.employmentTypeId }] : []),
      ...(query.employmentStatus ? [{ employmentStatus: query.employmentStatus }] : []),
      ...(query.managerId
        ? [
            {
              managers: {
                some: {
                  managerId: query.managerId,
                  OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }],
                },
              },
            },
          ]
        : []),
      ...(query.search
        ? [
            {
              OR: [
                { legalName: { contains: query.search, mode: 'insensitive' as const } },
                { preferredName: { contains: query.search, mode: 'insensitive' as const } },
                { employeeId: { contains: query.search, mode: 'insensitive' as const } },
                { officialEmail: { contains: query.search, mode: 'insensitive' as const } },
              ],
            },
          ]
        : []),
    ],
  };

  const orderBy: Prisma.EmployeeProfileOrderByWithRelationInput =
    query.sortBy === 'legalName'
      ? { legalName: query.sortOrder }
      : query.sortBy === 'employeeId'
        ? { employeeId: query.sortOrder }
        : query.sortBy === 'joiningDate'
          ? { joiningDate: query.sortOrder }
          : { createdAt: query.sortOrder };

  const [items, total] = await Promise.all([
    prisma.employeeProfile.findMany({
      where,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      include: {
        user: { select: { id: true, status: true, lastLoginAt: true, userRoles: { include: { role: true } } } },
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, name: true, code: true } },
        location: { select: { id: true, name: true, code: true, timezone: true } },
        employmentType: { select: { id: true, name: true, code: true } },
        workingCalendar: { select: { id: true, name: true, code: true, scheduleType: true } },
        holidayCalendar: { select: { id: true, name: true, code: true, year: true } },
        leavePolicy: { select: { id: true, name: true, code: true } },
        managers: {
          where: { OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }] },
          include: {
            manager: { select: { id: true, employeeId: true, legalName: true } },
          },
        },
      },
    }),
    prisma.employeeProfile.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
}

export async function getEmployeeDetail(auth: AuthContext, scope: DataScope, employeeProfileId: string) {
  const scopeFilter = buildScopeFilter(auth, scope);
  const employee = await prisma.employeeProfile.findFirst({
    where: {
      id: employeeProfileId,
      organizationId: auth.organizationId,
      deletedAt: null,
      AND: [scopeFilter],
    },
    include: {
      user: {
        select: {
          id: true,
          status: true,
          mfaEnabled: true,
          emailVerifiedAt: true,
          lastLoginAt: true,
          userRoles: { include: { role: { select: { id: true, code: true, name: true } } } },
        },
      },
      department: true,
      designation: true,
      location: true,
      employmentType: true,
      workingCalendar: true,
      holidayCalendar: true,
      leavePolicy: true,
      managers: {
        where: { OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }] },
        include: { manager: { select: { id: true, employeeId: true, legalName: true, officialEmail: true } } },
      },
    },
  });
  if (!employee) throw new NotFoundError('Employee not found');
  return employee;
}

export async function createEmployee(
  auth: AuthContext,
  input: z.infer<typeof createEmployeeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;

  const [dupEmpId, dupEmail] = await Promise.all([
    prisma.employeeProfile.findFirst({ where: { organizationId, employeeId: input.employeeId } }),
    prisma.user.findFirst({ where: { organizationId, officialEmail: input.officialEmail } }),
  ]);
  if (dupEmpId) {
    throw new ConflictError(`Employee ID '${input.employeeId}' already exists`, ERROR_CODES.DUPLICATE_RECORD);
  }
  if (dupEmail) {
    throw new ConflictError(`Official email '${input.officialEmail}' already exists`, ERROR_CODES.DUPLICATE_RECORD);
  }

  const [dept, desig, loc, empType] = await Promise.all([
    prisma.department.findFirst({ where: { id: input.departmentId, organizationId, deletedAt: null } }),
    prisma.designation.findFirst({ where: { id: input.designationId, organizationId, deletedAt: null } }),
    prisma.location.findFirst({ where: { id: input.locationId, organizationId, deletedAt: null } }),
    prisma.employmentType.findFirst({ where: { id: input.employmentTypeId, organizationId, deletedAt: null } }),
  ]);
  if (!dept || !desig || !loc || !empType) {
    throw new BusinessRuleError('Invalid department, designation, location, or employment type for organization');
  }

  // Resolve defaults if calendars/policy omitted
  let workScheduleId = input.workScheduleId ?? null;
  if (!workScheduleId) {
    const defWc = await prisma.workingCalendar.findFirst({
      where: { organizationId, isDefault: true, isActive: true, deletedAt: null },
      select: { id: true },
    });
    workScheduleId = defWc?.id ?? null;
  } else {
    const wc = await prisma.workingCalendar.findFirst({
      where: { id: workScheduleId, organizationId, deletedAt: null },
    });
    if (!wc) throw new BusinessRuleError('Working calendar not found in organization');
  }

  let holidayCalendarId = input.holidayCalendarId ?? null;
  if (!holidayCalendarId) {
    const defHc = await prisma.holidayCalendar.findFirst({
      where: {
        organizationId,
        isActive: true,
        deletedAt: null,
        OR: [{ locationId: loc.id }, { isDefault: true }],
      },
      orderBy: [{ locationId: 'desc' }, { isDefault: 'desc' }, { year: 'desc' }],
      select: { id: true },
    });
    holidayCalendarId = defHc?.id ?? null;
  } else {
    const hc = await prisma.holidayCalendar.findFirst({
      where: { id: holidayCalendarId, organizationId, deletedAt: null },
    });
    if (!hc) throw new BusinessRuleError('Holiday calendar not found in organization');
  }

  let leavePolicyId = input.leavePolicyId ?? null;
  if (leavePolicyId) {
    const pol = await prisma.leavePolicy.findFirst({
      where: { id: leavePolicyId, organizationId, isActive: true, deletedAt: null },
    });
    if (!pol) throw new BusinessRuleError('Leave policy not found in organization');
  }

  let rolesToAssign: string[] = input.roleIds ?? [];
  if (rolesToAssign.length === 0) {
    const defaultRole = await prisma.role.findFirst({
      where: { organizationId, code: SYSTEM_ROLES.EMPLOYEE },
    });
    if (defaultRole) rolesToAssign = [defaultRole.id];
  } else {
    const count = await prisma.role.count({ where: { organizationId, id: { in: rolesToAssign } } });
    if (count !== rolesToAssign.length) {
      throw new BusinessRuleError('One or more assigned roles do not belong to this organization');
    }
  }

  const rawInviteToken = generateRandomToken(32);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        organizationId,
        officialEmail: input.officialEmail,
        employeeCodeLogin: input.employeeId,
        status: AccountStatus.PENDING_INVITE,
      },
    });

    if (rolesToAssign.length > 0) {
      await tx.userRole.createMany({
        data: rolesToAssign.map((roleId) => ({
          organizationId,
          userId: user.id,
          roleId,
          assignedById: auth.userId,
        })),
      });
    }

    const profile = await tx.employeeProfile.create({
      data: {
        organizationId,
        userId: user.id,
        employeeId: input.employeeId,
        legalName: input.legalName,
        preferredName: input.preferredName ?? null,
        officialEmail: input.officialEmail,
        personalEmail: input.personalEmail || null,
        phone: input.phone ?? null,
        joiningDate: input.joiningDate,
        probationEndDate: input.probationEndDate ?? null,
        confirmationDate: input.confirmationDate ?? null,
        employmentStatus: input.employmentStatus,
        employmentTypeId: input.employmentTypeId,
        departmentId: input.departmentId,
        designationId: input.designationId,
        locationId: input.locationId,
        country: input.country,
        timezone: input.timezone || loc.timezone,
        workScheduleId,
        holidayCalendarId,
        leavePolicyId,
      },
      include: {
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, name: true, code: true } },
        location: { select: { id: true, name: true, code: true } },
        employmentType: { select: { id: true, name: true, code: true } },
      },
    });

    if (leavePolicyId) {
      await tx.employeeLeavePolicy.create({
        data: {
          organizationId,
          employeeId: profile.id,
          policyId: leavePolicyId,
          effectiveFrom: input.joiningDate,
          assignedById: auth.userId,
        },
      });
    }

    let initializedBalances: { leaveYear: number; initialized: Array<{ leaveTypeCode: string; amount: number }> } | null =
      null;
    if (leavePolicyId && input.initializeBalances !== false) {
      initializedBalances = await initializeProratedBalancesForEmployee(tx, {
        organizationId,
        employeeId: profile.id,
        employmentTypeId: profile.employmentTypeId,
        employmentStatus: profile.employmentStatus,
        effectiveDate: profile.joiningDate,
        leavePolicyId,
        actorId: auth.userId,
        mode: 'ONBOARDING',
      });
    }

    if (input.reportingManagerId) {
      const mgr = await tx.employeeProfile.findFirst({
        where: { id: input.reportingManagerId, organizationId, deletedAt: null },
      });
      if (!mgr) throw new BusinessRuleError('Reporting manager not found in organization');
      await tx.reportingRelationship.create({
        data: {
          organizationId,
          employeeId: profile.id,
          managerId: mgr.id,
          relationshipType: RelationshipType.PRIMARY,
          effectiveFrom: input.joiningDate,
        },
      });
    }

    if (input.secondaryManagerId) {
      const secMgr = await tx.employeeProfile.findFirst({
        where: { id: input.secondaryManagerId, organizationId, deletedAt: null },
      });
      if (!secMgr) throw new BusinessRuleError('Secondary manager not found in organization');
      await tx.reportingRelationship.create({
        data: {
          organizationId,
          employeeId: profile.id,
          managerId: secMgr.id,
          relationshipType: RelationshipType.SECONDARY,
          effectiveFrom: input.joiningDate,
        },
      });
    }

    await tx.employeeEmploymentHistory.create({
      data: {
        organizationId,
        employeeId: profile.id,
        changeType: 'ONBOARDED',
        effectiveDate: input.joiningDate,
        newSnapshotJson: {
          ...(profile as unknown as Record<string, unknown>),
          initializedBalances,
        } as Prisma.InputJsonValue,
        reason: 'Initial employee onboarding',
        changedById: auth.userId,
      },
    });

    await tx.verificationToken.create({
      data: {
        organizationId,
        userId: user.id,
        purpose: TokenPurpose.INVITE_ACTIVATION,
        tokenHash: sha256(rawInviteToken),
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_CREATED',
      entityType: 'employee_profile',
      entityId: profile.id,
      newValues: {
        employeeId: profile.employeeId,
        officialEmail: profile.officialEmail,
        leavePolicyId,
        initializedBalances,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { profile, userId: user.id, initializedBalances };
  });

  if (input.sendInvite !== false) {
    await dispatchNotification({
      organizationId,
      eventKey: NOTIFICATION_EVENTS.SECURITY_ALERT,
      dedupeKey: `invite:${created.profile.id}:${created.profile.employmentEpisode}`,
      recipient: {
        userId: created.userId,
        email: created.profile.officialEmail,
        name: created.profile.legalName,
      },
      variables: {
        alertTitle: 'Welcome to ELMS — Activate Your Account',
        alertMessage: `Your employee account (${created.profile.employeeId}) has been created. Use activation token ${rawInviteToken} at ${env.APP_URL}/activate?token=${rawInviteToken} within 72 hours.`,
      },
      entityType: 'employee_profile',
      entityId: created.profile.id,
    });
  }

  return {
    employee: created.profile,
    initializedBalances: created.initializedBalances,
    ...(env.NODE_ENV !== 'production' ? { devActivationToken: rawInviteToken } : {}),
  };
}

export async function updateEmployee(
  auth: AuthContext,
  scope: DataScope,
  employeeProfileId: string,
  input: z.infer<typeof updateEmployeeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;
  const existing = await prisma.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Employee not found');

  if (scope === DataScope.SELF) {
    if (existing.userId !== auth.userId) {
      throw new ForbiddenError('You may only update your own permitted profile fields');
    }
    const selfAllowed = {
      ...(input.preferredName !== undefined ? { preferredName: input.preferredName } : {}),
      ...(input.personalEmail !== undefined ? { personalEmail: input.personalEmail || null } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
    };
    const updatedSelf = await prisma.employeeProfile.update({
      where: { id: existing.id },
      data: selfAllowed,
    });
    return updatedSelf;
  }

  const { reportingManagerId, secondaryManagerId, reason, effectiveDate, ...profileFields } = input;
  const effDate = effectiveDate ?? new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.employeeProfile.update({
      where: { id: existing.id },
      data: {
        ...profileFields,
        ...(profileFields.personalEmail === '' ? { personalEmail: null } : {}),
      },
    });

    if (reportingManagerId !== undefined) {
      await tx.reportingRelationship.updateMany({
        where: {
          organizationId,
          employeeId: existing.id,
          relationshipType: RelationshipType.PRIMARY,
          effectiveTo: null,
        },
        data: { effectiveTo: effDate },
      });
      if (reportingManagerId) {
        await checkReportingCycle(tx, organizationId, existing.id, reportingManagerId);
        const mgr = await tx.employeeProfile.findFirst({
          where: { id: reportingManagerId, organizationId, deletedAt: null },
        });
        if (!mgr) throw new BusinessRuleError('Reporting manager not found in organization');
        await tx.reportingRelationship.create({
          data: {
            organizationId,
            employeeId: existing.id,
            managerId: reportingManagerId,
            relationshipType: RelationshipType.PRIMARY,
            effectiveFrom: effDate,
          },
        });
      }
    }

    if (secondaryManagerId !== undefined) {
      await tx.reportingRelationship.updateMany({
        where: {
          organizationId,
          employeeId: existing.id,
          relationshipType: RelationshipType.SECONDARY,
          effectiveTo: null,
        },
        data: { effectiveTo: effDate },
      });
      if (secondaryManagerId) {
        await checkReportingCycle(tx, organizationId, existing.id, secondaryManagerId);
        const secMgr = await tx.employeeProfile.findFirst({
          where: { id: secondaryManagerId, organizationId, deletedAt: null },
        });
        if (!secMgr) throw new BusinessRuleError('Secondary manager not found in organization');
        await tx.reportingRelationship.create({
          data: {
            organizationId,
            employeeId: existing.id,
            managerId: secondaryManagerId,
            relationshipType: RelationshipType.SECONDARY,
            effectiveFrom: effDate,
          },
        });
      }
    }

    await tx.employeeEmploymentHistory.create({
      data: {
        organizationId,
        employeeId: existing.id,
        changeType: 'PROFILE_UPDATED',
        effectiveDate: effDate,
        oldSnapshotJson: existing as unknown as Prisma.InputJsonValue,
        newSnapshotJson: next as unknown as Prisma.InputJsonValue,
        reason: reason ?? 'Employee profile updated',
        changedById: auth.userId,
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_UPDATED',
      entityType: 'employee_profile',
      entityId: existing.id,
      oldValues: existing,
      newValues: next,
      reason: reason ?? null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return next;
  });

  return updated;
}

export async function transferEmployee(
  auth: AuthContext,
  employeeProfileId: string,
  input: z.infer<typeof transferEmployeeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;
  const existing = await prisma.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Employee not found');

  if (input.departmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: input.departmentId, organizationId, deletedAt: null },
    });
    if (!dept) throw new BusinessRuleError('Target department not found in organization');
  }
  if (input.designationId) {
    const desig = await prisma.designation.findFirst({
      where: { id: input.designationId, organizationId, deletedAt: null },
    });
    if (!desig) throw new BusinessRuleError('Target designation not found in organization');
  }
  let targetLocationTimezone: string | undefined;
  if (input.locationId) {
    const loc = await prisma.location.findFirst({
      where: { id: input.locationId, organizationId, deletedAt: null },
    });
    if (!loc) throw new BusinessRuleError('Target location not found in organization');
    targetLocationTimezone = loc.timezone;
  }
  if (input.employmentTypeId) {
    const et = await prisma.employmentType.findFirst({
      where: { id: input.employmentTypeId, organizationId, deletedAt: null },
    });
    if (!et) throw new BusinessRuleError('Target employment type not found in organization');
  }
  if (input.workScheduleId) {
    const wc = await prisma.workingCalendar.findFirst({
      where: { id: input.workScheduleId, organizationId, deletedAt: null },
    });
    if (!wc) throw new BusinessRuleError('Target working calendar not found in organization');
  }
  if (input.holidayCalendarId) {
    const hc = await prisma.holidayCalendar.findFirst({
      where: { id: input.holidayCalendarId, organizationId, deletedAt: null },
    });
    if (!hc) throw new BusinessRuleError('Target holiday calendar not found in organization');
  }
  if (input.leavePolicyId) {
    const lp = await prisma.leavePolicy.findFirst({
      where: { id: input.leavePolicyId, organizationId, isActive: true, deletedAt: null },
    });
    if (!lp) throw new BusinessRuleError('Target leave policy not found in organization');
  }

  const effDate = input.effectiveDate;

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.employeeProfile.update({
      where: { id: existing.id },
      data: {
        ...(input.departmentId ? { departmentId: input.departmentId } : {}),
        ...(input.designationId ? { designationId: input.designationId } : {}),
        ...(input.locationId ? { locationId: input.locationId } : {}),
        ...(input.employmentTypeId ? { employmentTypeId: input.employmentTypeId } : {}),
        ...(input.workScheduleId !== undefined ? { workScheduleId: input.workScheduleId } : {}),
        ...(input.holidayCalendarId !== undefined ? { holidayCalendarId: input.holidayCalendarId } : {}),
        ...(input.leavePolicyId !== undefined ? { leavePolicyId: input.leavePolicyId } : {}),
        ...(input.timezone ? { timezone: input.timezone } : targetLocationTimezone ? { timezone: targetLocationTimezone } : {}),
      },
      include: {
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, name: true, code: true } },
        location: { select: { id: true, name: true, code: true } },
        employmentType: { select: { id: true, name: true, code: true } },
        leavePolicy: { select: { id: true, name: true, code: true } },
      },
    });

    if (input.leavePolicyId && input.leavePolicyId !== existing.leavePolicyId) {
      await tx.employeeLeavePolicy.updateMany({
        where: { organizationId, employeeId: existing.id, effectiveTo: null },
        data: { effectiveTo: dayBeforeUtc(effDate) },
      });
      await tx.employeeLeavePolicy.create({
        data: {
          organizationId,
          employeeId: existing.id,
          policyId: input.leavePolicyId,
          effectiveFrom: effDate,
          assignedById: auth.userId,
        },
      });
    }

    if (input.reportingManagerId !== undefined) {
      await tx.reportingRelationship.updateMany({
        where: {
          organizationId,
          employeeId: existing.id,
          relationshipType: RelationshipType.PRIMARY,
          effectiveTo: null,
        },
        data: { effectiveTo: dayBeforeUtc(effDate) },
      });
      if (input.reportingManagerId) {
        await checkReportingCycle(tx, organizationId, existing.id, input.reportingManagerId);
        const mgr = await tx.employeeProfile.findFirst({
          where: { id: input.reportingManagerId, organizationId, deletedAt: null },
        });
        if (!mgr) throw new BusinessRuleError('Reporting manager not found in organization');
        await tx.reportingRelationship.create({
          data: {
            organizationId,
            employeeId: existing.id,
            managerId: input.reportingManagerId,
            relationshipType: RelationshipType.PRIMARY,
            effectiveFrom: effDate,
          },
        });
      }
    }

    if (input.secondaryManagerId !== undefined) {
      await tx.reportingRelationship.updateMany({
        where: {
          organizationId,
          employeeId: existing.id,
          relationshipType: RelationshipType.SECONDARY,
          effectiveTo: null,
        },
        data: { effectiveTo: dayBeforeUtc(effDate) },
      });
      if (input.secondaryManagerId) {
        await checkReportingCycle(tx, organizationId, existing.id, input.secondaryManagerId);
        const secMgr = await tx.employeeProfile.findFirst({
          where: { id: input.secondaryManagerId, organizationId, deletedAt: null },
        });
        if (!secMgr) throw new BusinessRuleError('Secondary manager not found in organization');
        await tx.reportingRelationship.create({
          data: {
            organizationId,
            employeeId: existing.id,
            managerId: input.secondaryManagerId,
            relationshipType: RelationshipType.SECONDARY,
            effectiveFrom: effDate,
          },
        });
      }
    }

    await tx.employeeEmploymentHistory.create({
      data: {
        organizationId,
        employeeId: existing.id,
        changeType: 'TRANSFERRED',
        effectiveDate: effDate,
        oldSnapshotJson: existing as unknown as Prisma.InputJsonValue,
        newSnapshotJson: next as unknown as Prisma.InputJsonValue,
        reason: input.reason,
        changedById: auth.userId,
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_TRANSFERRED',
      entityType: 'employee_profile',
      entityId: existing.id,
      oldValues: {
        departmentId: existing.departmentId,
        designationId: existing.designationId,
        locationId: existing.locationId,
        leavePolicyId: existing.leavePolicyId,
      },
      newValues: {
        departmentId: next.departmentId,
        designationId: next.designationId,
        locationId: next.locationId,
        leavePolicyId: next.leavePolicyId,
        effectiveDate: dateToIsoUtc(effDate),
      },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return next;
  });

  return updated;
}

async function computeOffboardSettlement(
  tx: Prisma.TransactionClient | typeof prisma,
  organizationId: string,
  employeeId: string,
  fallbackLeavePolicyId: string | null,
  asOfDate: Date,
) {
  const leaveYear = asOfDate.getUTCFullYear();
  const accounts = await tx.leaveBalanceAccount.findMany({
    where: { organizationId, employeeId, leaveYear },
    include: { leaveType: { select: { id: true, code: true, name: true, isPaid: true } } },
  });

  const assignment = await tx.employeeLeavePolicy.findFirst({
    where: {
      organizationId,
      employeeId,
      effectiveFrom: { lte: asOfDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });
  const policyId = assignment?.policyId ?? fallbackLeavePolicyId;
  const policy = policyId
    ? await tx.leavePolicy.findFirst({
        where: { id: policyId, organizationId, deletedAt: null },
        include: {
          versions: {
            include: { leaveTypes: { include: { encashmentRule: true } } },
          },
        },
      })
    : null;
  const version = policy ? resolveEffectivePolicyVersion(policy.versions, asOfDate, false) : null;

  const items = accounts.map((acc) => {
    const avail = Number(acc.availableBalance);
    const plt = version?.leaveTypes.find((x) => x.leaveTypeId === acc.leaveTypeId);
    const encRule = plt?.encashmentRule;
    const encashEnabled = Boolean(encRule?.enabled) && acc.leaveType.isPaid;
    const minRetain = Number(encRule?.minBalanceToRetain ?? 0);
    const maxCap = Number(encRule?.maxEncashmentDays ?? 0);

    let encashableDays = 0;
    if (encashEnabled && avail > minRetain) {
      const eligible = avail - minRetain;
      encashableDays = maxCap > 0 ? Math.min(eligible, maxCap) : eligible;
      encashableDays = Math.round(encashableDays * 1000) / 1000;
    }

    const negativeRecoveryDays = avail < 0 ? Math.abs(Math.round(avail * 1000) / 1000) : 0;
    const nonEncashableDays = Math.max(0, Math.round((Math.max(0, avail) - encashableDays) * 1000) / 1000);

    return {
      leaveTypeId: acc.leaveTypeId,
      leaveTypeCode: acc.leaveType.code,
      leaveTypeName: acc.leaveType.name,
      isPaid: acc.leaveType.isPaid,
      availableBalance: avail,
      pendingReserved: Number(acc.pendingReserved),
      encashmentEnabled: encashEnabled,
      encashableDays,
      nonEncashableDays,
      negativeRecoveryDays,
    };
  });

  return {
    leaveYear,
    totalAvailableDays: Math.round(items.reduce((s, i) => s + Math.max(0, i.availableBalance), 0) * 1000) / 1000,
    totalEncashableDays: Math.round(items.reduce((s, i) => s + i.encashableDays, 0) * 1000) / 1000,
    totalNegativeRecoveryDays: Math.round(items.reduce((s, i) => s + i.negativeRecoveryDays, 0) * 1000) / 1000,
    items,
  };
}

export async function getOffboardPreview(
  auth: AuthContext,
  employeeProfileId: string,
  lastWorkingDateIso: string,
) {
  const employee = await prisma.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId: auth.organizationId, deletedAt: null },
    select: {
      id: true,
      userId: true,
      employeeId: true,
      legalName: true,
      employmentStatus: true,
      leavePolicyId: true,
      timezone: true,
    },
  });
  if (!employee) throw new NotFoundError('Employee not found');

  const lwdDate = new Date(`${lastWorkingDateIso}T00:00:00.000Z`);

  const [futureLeaves, pendingApprovals, directReports, settlementPreview] = await Promise.all([
    prisma.leaveApplication.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        endDate: { gt: lwdDate },
        status: { notIn: [...TERMINAL_OR_INACTIVE_LEAVE_STATUSES] as LeaveApplicationStatus[] },
      },
      include: { leaveType: { select: { id: true, code: true, name: true } } },
      orderBy: { startDate: 'asc' },
    }),
    prisma.approvalAssignment.findMany({
      where: {
        organizationId: auth.organizationId,
        assignedApproverId: employee.userId,
        status: ApprovalAssignmentStatus.PENDING,
      },
      include: {
        leaveApplication: {
          select: {
            id: true,
            referenceNumber: true,
            startDate: true,
            endDate: true,
            employee: { select: { id: true, employeeId: true, legalName: true } },
          },
        },
      },
    }),
    prisma.reportingRelationship.findMany({
      where: {
        organizationId: auth.organizationId,
        managerId: employee.id,
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: lwdDate } }],
      },
      include: {
        employee: { select: { id: true, employeeId: true, legalName: true } },
      },
    }),
    computeOffboardSettlement(
      prisma,
      auth.organizationId,
      employee.id,
      employee.leavePolicyId,
      lwdDate,
    ),
  ]);

  return {
    employee,
    lastWorkingDate: lastWorkingDateIso,
    futureLeaves: futureLeaves.map((l) => ({
      id: l.id,
      referenceNumber: l.referenceNumber,
      leaveType: l.leaveType,
      startDate: dateToIsoUtc(l.startDate),
      endDate: dateToIsoUtc(l.endDate),
      deductibleUnits: Number(l.deductibleUnits),
      status: l.status,
    })),
    pendingApprovals: pendingApprovals.map((a) => ({
      assignmentId: a.id,
      stepOrder: a.stepOrder,
      leaveApplicationId: a.leaveApplication.id,
      referenceNumber: a.leaveApplication.referenceNumber,
      applicant: a.leaveApplication.employee,
      startDate: dateToIsoUtc(a.leaveApplication.startDate),
      endDate: dateToIsoUtc(a.leaveApplication.endDate),
    })),
    directReports: directReports.map((r) => ({
      relationshipId: r.id,
      relationshipType: r.relationshipType,
      employee: r.employee,
    })),
    settlementPreview,
  };
}

export async function offboardEmployee(
  auth: AuthContext,
  employeeProfileId: string,
  input: z.infer<typeof offboardEmployeeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;
  const employee = await prisma.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId, deletedAt: null },
    include: { user: { select: { id: true, status: true, officialEmail: true } } },
  });
  if (!employee) throw new NotFoundError('Employee not found');

  if (
    employee.employmentStatus === EmploymentStatus.RESIGNED ||
    employee.employmentStatus === EmploymentStatus.TERMINATED
  ) {
    throw new ConflictError('Employee is already offboarded', ERROR_CODES.CONFLICT);
  }

  const lwdDate = new Date(`${input.lastWorkingDate}T00:00:00.000Z`);
  const todayIso = getTodayIsoInTimezone(employee.timezone || 'UTC');
  const deactivateNow = input.lastWorkingDate <= todayIso || input.deactivateAuthImmediately;

  // Validate reassignment targets upfront if provided
  if (input.reassignApprovalsToUserId) {
    if (input.reassignApprovalsToUserId === employee.userId) {
      throw new BusinessRuleError('Cannot reassign approvals to the employee being offboarded');
    }
    const targetUser = await prisma.user.findFirst({
      where: {
        id: input.reassignApprovalsToUserId,
        organizationId,
        status: AccountStatus.ACTIVE,
        deletedAt: null,
      },
    });
    if (!targetUser) throw new BusinessRuleError('Replacement approver must be an active user in the organization');
  }

  if (input.newManagerForDirectReportsId) {
    if (input.newManagerForDirectReportsId === employee.id) {
      throw new BusinessRuleError('Cannot reassign direct reports to the employee being offboarded');
    }
    const targetMgr = await prisma.employeeProfile.findFirst({
      where: { id: input.newManagerForDirectReportsId, organizationId, deletedAt: null },
    });
    if (!targetMgr) throw new BusinessRuleError('Target manager for direct reports not found');
  }

  const result = await prisma.$transaction(async (tx) => {
    // 1. Handle future/overlapping leaves past lastWorkingDate
    const futureLeaves = await tx.leaveApplication.findMany({
      where: {
        organizationId,
        employeeId: employee.id,
        endDate: { gt: lwdDate },
        status: { notIn: [...TERMINAL_OR_INACTIVE_LEAVE_STATUSES] as LeaveApplicationStatus[] },
      },
    });

    const cancelledLeaveIds: string[] = [];
    const flaggedLeaveIds: string[] = [];

    for (const leave of futureLeaves) {
      if (input.futureLeaveAction === 'REVIEW_ONLY') {
        flaggedLeaveIds.push(leave.id);
        continue;
      }

      const policySnap = (leave.policySnapshotJson ?? {}) as { pendingStrategy?: PendingStrategy };
      const pendingStrategy: PendingStrategy = policySnap.pendingStrategy ?? 'RESERVE_ON_SUBMIT';

      if (leave.status === LeaveApplicationStatus.APPROVED) {
        await tx.leaveApplication.update({
          where: { id: leave.id },
          data: { status: LeaveApplicationStatus.CANCELLED },
        });
        await tx.leaveApplicationHistory.create({
          data: {
            organizationId,
            leaveApplicationId: leave.id,
            fromStatus: leave.status,
            toStatus: LeaveApplicationStatus.CANCELLED,
            actorId: auth.userId,
            comment: `Cancelled due to offboarding (LWD ${input.lastWorkingDate}): ${input.reason}`,
          },
        });
        await reverseLeaveConsumption(tx, {
          organizationId,
          leaveApplicationId: leave.id,
          actorId: auth.userId,
          idempotencyKey: `offboard:${employee.id}:${leave.id}`,
          reason: `Reversal on offboarding cancellation (${leave.referenceNumber})`,
        });
      } else {
        await tx.leaveApplication.update({
          where: { id: leave.id },
          data: { status: LeaveApplicationStatus.CANCELLED },
        });
        await tx.approvalAssignment.updateMany({
          where: {
            organizationId,
            leaveApplicationId: leave.id,
            status: ApprovalAssignmentStatus.PENDING,
          },
          data: { status: ApprovalAssignmentStatus.CANCELLED, actedAt: new Date() },
        });
        await tx.leaveApplicationHistory.create({
          data: {
            organizationId,
            leaveApplicationId: leave.id,
            fromStatus: leave.status,
            toStatus: LeaveApplicationStatus.CANCELLED,
            actorId: auth.userId,
            comment: `Cancelled due to offboarding (LWD ${input.lastWorkingDate}): ${input.reason}`,
          },
        });
        if (pendingStrategy === 'RESERVE_ON_SUBMIT') {
          await releaseReservedBalance(tx, {
            organizationId,
            employeeId: employee.id,
            leaveTypeId: leave.leaveTypeId,
            leaveYear: leave.leaveYear,
            leaveApplicationId: leave.id,
            amount: Number(leave.deductibleUnits),
            idempotencyKey: `offboard-release:${leave.id}`,
            actorId: auth.userId,
            reason: `Release reserved balance on offboarding (${leave.referenceNumber})`,
          });
        }
      }
      cancelledLeaveIds.push(leave.id);
    }

    // 2. Reassign pending approvals assigned to this employee
    const pendingAssignments = await tx.approvalAssignment.findMany({
      where: {
        organizationId,
        assignedApproverId: employee.userId,
        status: ApprovalAssignmentStatus.PENDING,
      },
      include: {
        leaveApplication: { include: { employee: { select: { userId: true } } } },
      },
    });

    const reassignedAssignmentIds: string[] = [];
    if (pendingAssignments.length > 0) {
      if (!input.reassignApprovalsToUserId) {
        throw new BusinessRuleError(
          `Employee has ${pendingAssignments.length} pending approval assignment(s). Please select a replacement approver.`,
        );
      }

      // Find an active HR/Super Admin fallback in case replacement approver is the applicant of one item
      const hrFallback = await tx.user.findFirst({
        where: {
          organizationId,
          status: AccountStatus.ACTIVE,
          deletedAt: null,
          id: { not: employee.userId },
          userRoles: {
            some: { role: { code: { in: [SYSTEM_ROLES.HR_ADMIN, SYSTEM_ROLES.SUPER_ADMIN] } } },
          },
        },
        select: { id: true },
      });

      for (const assign of pendingAssignments) {
        const targetApproverId =
          assign.leaveApplication.employee.userId === input.reassignApprovalsToUserId
            ? hrFallback?.id ?? input.reassignApprovalsToUserId
            : input.reassignApprovalsToUserId;

        await reassignApprovalAssignment(tx, {
          organizationId,
          assignmentId: assign.id,
          newApproverUserId: targetApproverId,
          actorUserId: auth.userId,
          reason: `Approver offboarding (LWD ${input.lastWorkingDate}): ${input.reason}`,
          requestId: meta.requestId,
        });
        reassignedAssignmentIds.push(assign.id);
      }
    }

    // 3. Reassign direct reports if requested
    if (input.newManagerForDirectReportsId) {
      const currentReports = await tx.reportingRelationship.findMany({
        where: {
          organizationId,
          managerId: employee.id,
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: lwdDate } }],
        },
      });
      await tx.reportingRelationship.updateMany({
        where: {
          organizationId,
          managerId: employee.id,
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: lwdDate } }],
        },
        data: { effectiveTo: lwdDate },
      });
      for (const rel of currentReports) {
        if (rel.employeeId === input.newManagerForDirectReportsId) continue;
        await tx.reportingRelationship.create({
          data: {
            organizationId,
            employeeId: rel.employeeId,
            managerId: input.newManagerForDirectReportsId,
            relationshipType: rel.relationshipType,
            effectiveFrom: lwdDate,
          },
        });
      }
    }

    // 4. Compute settlement after cancellations/reversals
    const settlementSummary = await computeOffboardSettlement(
      tx,
      organizationId,
      employee.id,
      employee.leavePolicyId,
      lwdDate,
    );

    if (input.createSettlementEncashment) {
      for (const item of settlementSummary.items) {
        if (item.encashableDays > 0) {
          await tx.leaveEncashmentRequest.create({
            data: {
              organizationId,
              employeeId: employee.id,
              leaveTypeId: item.leaveTypeId,
              leaveYear: settlementSummary.leaveYear,
              daysRequested: item.encashableDays,
              status: EncashmentStatus.PENDING,
              reason: `Offboarding leave settlement (LWD ${input.lastWorkingDate})`,
            },
          });
        }
      }
    }

    // 5. Update employee status, LWD, and immediate or scheduled auth deactivation
    const nextEmploymentStatus = deactivateNow
      ? (input.terminationType as EmploymentStatus)
      : EmploymentStatus.NOTICE;
    const scheduledDeactivationAt = deactivateNow
      ? null
      : new Date(zonedDateTimeToUtcMs(input.lastWorkingDate, '23:59', employee.timezone || 'UTC'));

    const updatedProfile = await tx.employeeProfile.update({
      where: { id: employee.id },
      data: {
        lastWorkingDate: lwdDate,
        employmentStatus: nextEmploymentStatus,
        offboardingTargetStatus: deactivateNow ? null : (input.terminationType as EmploymentStatus),
        scheduledDeactivationAt,
      },
    });

    if (deactivateNow) {
      await tx.user.update({
        where: { id: employee.userId },
        data: { status: AccountStatus.DEACTIVATED },
      });
      await tx.userSession.updateMany({
        where: { organizationId, userId: employee.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await tx.employeeEmploymentHistory.create({
      data: {
        organizationId,
        employeeId: employee.id,
        changeType: 'OFFBOARDED',
        effectiveDate: lwdDate,
        oldSnapshotJson: employee as unknown as Prisma.InputJsonValue,
        newSnapshotJson: {
          employmentStatus: nextEmploymentStatus,
          lastWorkingDate: input.lastWorkingDate,
          terminationType: input.terminationType,
          authDeactivatedImmediately: deactivateNow,
          scheduledDeactivationAt: scheduledDeactivationAt?.toISOString() ?? null,
          cancelledLeaveIds,
          flaggedLeaveIds,
          reassignedAssignmentIds,
          settlementSummary,
        } as unknown as Prisma.InputJsonValue,
        reason: input.reason,
        changedById: auth.userId,
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_OFFBOARDED',
      entityType: 'employee_profile',
      entityId: employee.id,
      oldValues: { employmentStatus: employee.employmentStatus, lastWorkingDate: employee.lastWorkingDate },
      newValues: {
        employmentStatus: nextEmploymentStatus,
        lastWorkingDate: input.lastWorkingDate,
        authDeactivatedImmediately: deactivateNow,
        cancelledLeavesCount: cancelledLeaveIds.length,
        reassignedApprovalsCount: reassignedAssignmentIds.length,
        totalEncashableDays: settlementSummary.totalEncashableDays,
      },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      employee: updatedProfile,
      authDeactivatedImmediately: deactivateNow,
      scheduledDeactivationAt,
      cancelledLeaveIds,
      flaggedLeaveIds,
      reassignedAssignmentIds,
      settlementSummary,
    };
  });

  await dispatchNotification({
    organizationId,
    eventKey: NOTIFICATION_EVENTS.SECURITY_ALERT,
    dedupeKey: `offboard:${employee.id}:${input.lastWorkingDate}`,
    recipient: {
      userId: employee.user.id,
      email: employee.user.officialEmail,
      name: employee.legalName,
    },
    variables: {
      alertTitle: 'Offboarding Processed',
      alertMessage: `Your offboarding has been recorded with last working date ${input.lastWorkingDate}.`,
    },
    entityType: 'employee_profile',
    entityId: employee.id,
  });

  return result;
}

export async function processScheduledOffboardingDeactivations(
  auth: AuthContext,
  asOfTime?: Date,
  meta?: { requestId?: string },
) {
  const cutoff = asOfTime ?? new Date();
  const candidates = await prisma.employeeProfile.findMany({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      scheduledDeactivationAt: { not: null, lte: cutoff },
    },
    include: { user: { select: { id: true, status: true } } },
  });

  let deactivatedCount = 0;
  for (const emp of candidates) {
    await prisma.$transaction(async (tx) => {
      const targetStatus = emp.offboardingTargetStatus ?? EmploymentStatus.RESIGNED;
      await tx.employeeProfile.update({
        where: { id: emp.id },
        data: {
          employmentStatus: targetStatus,
          scheduledDeactivationAt: null,
          offboardingTargetStatus: null,
        },
      });
      await tx.user.update({
        where: { id: emp.userId },
        data: { status: AccountStatus.DEACTIVATED },
      });
      await tx.userSession.updateMany({
        where: { organizationId: auth.organizationId, userId: emp.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.employeeEmploymentHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeId: emp.id,
          changeType: 'AUTH_DEACTIVATED',
          effectiveDate: cutoff,
          oldSnapshotJson: { employmentStatus: emp.employmentStatus, userStatus: emp.user.status },
          newSnapshotJson: { employmentStatus: targetStatus, userStatus: AccountStatus.DEACTIVATED },
          reason: 'Scheduled offboarding auth deactivation executed after last working date',
          changedById: auth.userId,
        },
      });
      await recordAuditLog(tx, {
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'EMPLOYEE_OFFBOARDING_DEACTIVATED',
        entityType: 'employee_profile',
        entityId: emp.id,
        newValues: { employmentStatus: targetStatus, userStatus: AccountStatus.DEACTIVATED },
        requestId: meta?.requestId,
      });
    });
    deactivatedCount += 1;
  }

  return { checkedCount: candidates.length, deactivatedCount, cutoff: cutoff.toISOString() };
}

export async function rehireEmployee(
  auth: AuthContext,
  employeeProfileId: string,
  input: z.infer<typeof rehireEmployeeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;
  const existing = await prisma.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId },
    include: { user: { select: { id: true, officialEmail: true, status: true } } },
  });
  if (!existing) throw new NotFoundError('Employee not found');

  const isOffboardedOrDeactivated =
    existing.employmentStatus === EmploymentStatus.RESIGNED ||
    existing.employmentStatus === EmploymentStatus.TERMINATED ||
    existing.employmentStatus === EmploymentStatus.NOTICE ||
    existing.user.status === AccountStatus.DEACTIVATED;
  if (!isOffboardedOrDeactivated) {
    throw new BusinessRuleError('Only offboarded, notice, or deactivated employees can be rehired');
  }

  const finalEmployeeId = input.newEmployeeId ?? existing.employeeId;
  if (finalEmployeeId !== existing.employeeId) {
    const dup = await prisma.employeeProfile.findFirst({
      where: { organizationId, employeeId: finalEmployeeId, id: { not: existing.id } },
    });
    if (dup) {
      throw new ConflictError(`Employee ID '${finalEmployeeId}' is already in use`, ERROR_CODES.DUPLICATE_RECORD);
    }
  }

  const [dept, desig, loc, empType] = await Promise.all([
    prisma.department.findFirst({ where: { id: input.departmentId, organizationId, deletedAt: null } }),
    prisma.designation.findFirst({ where: { id: input.designationId, organizationId, deletedAt: null } }),
    prisma.location.findFirst({ where: { id: input.locationId, organizationId, deletedAt: null } }),
    prisma.employmentType.findFirst({ where: { id: input.employmentTypeId, organizationId, deletedAt: null } }),
  ]);
  if (!dept || !desig || !loc || !empType) {
    throw new BusinessRuleError('Invalid department, designation, location, or employment type');
  }

  const rehireDateObj = new Date(`${input.rehireDate}T00:00:00.000Z`);
  const effectivePolicyId = input.leavePolicyId !== undefined ? input.leavePolicyId : existing.leavePolicyId;
  const rawInviteToken = generateRandomToken(32);

  const result = await prisma.$transaction(async (tx) => {
    const nextEpisode = existing.employmentEpisode + 1;
    const updatedProfile = await tx.employeeProfile.update({
      where: { id: existing.id },
      data: {
        employeeId: finalEmployeeId,
        joiningDate: rehireDateObj,
        probationEndDate: input.probationEndDate ?? null,
        lastWorkingDate: null,
        scheduledDeactivationAt: null,
        offboardingTargetStatus: null,
        deletedAt: null,
        employmentEpisode: nextEpisode,
        employmentStatus: input.employmentStatus,
        employmentTypeId: input.employmentTypeId,
        departmentId: input.departmentId,
        designationId: input.designationId,
        locationId: input.locationId,
        workScheduleId: input.workScheduleId !== undefined ? input.workScheduleId : existing.workScheduleId,
        holidayCalendarId: input.holidayCalendarId !== undefined ? input.holidayCalendarId : existing.holidayCalendarId,
        leavePolicyId: effectivePolicyId,
        timezone: input.timezone ?? loc.timezone,
      },
      include: {
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, name: true, code: true } },
        location: { select: { id: true, name: true, code: true } },
        employmentType: { select: { id: true, name: true, code: true } },
        leavePolicy: { select: { id: true, name: true, code: true } },
      },
    });

    await tx.user.update({
      where: { id: existing.userId },
      data: {
        employeeCodeLogin: finalEmployeeId,
        status: input.sendInvite ? AccountStatus.PENDING_INVITE : AccountStatus.ACTIVE,
        deletedAt: null,
      },
    });

    if (input.sendInvite) {
      await tx.verificationToken.create({
        data: {
          organizationId,
          userId: existing.userId,
          purpose: TokenPurpose.INVITE_ACTIVATION,
          tokenHash: sha256(rawInviteToken),
          expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        },
      });
    }

    if (effectivePolicyId) {
      await tx.employeeLeavePolicy.updateMany({
        where: { organizationId, employeeId: existing.id, effectiveTo: null },
        data: { effectiveTo: dayBeforeUtc(rehireDateObj) },
      });
      await tx.employeeLeavePolicy.create({
        data: {
          organizationId,
          employeeId: existing.id,
          policyId: effectivePolicyId,
          effectiveFrom: rehireDateObj,
          assignedById: auth.userId,
        },
      });
    }

    if (input.reportingManagerId !== undefined) {
      await tx.reportingRelationship.updateMany({
        where: {
          organizationId,
          employeeId: existing.id,
          relationshipType: RelationshipType.PRIMARY,
          effectiveTo: null,
        },
        data: { effectiveTo: dayBeforeUtc(rehireDateObj) },
      });
      if (input.reportingManagerId) {
        await checkReportingCycle(tx, organizationId, existing.id, input.reportingManagerId);
        await tx.reportingRelationship.create({
          data: {
            organizationId,
            employeeId: existing.id,
            managerId: input.reportingManagerId,
            relationshipType: RelationshipType.PRIMARY,
            effectiveFrom: rehireDateObj,
          },
        });
      }
    }

    let initializedBalances: { leaveYear: number; initialized: Array<{ leaveTypeCode: string; amount: number }> } | null =
      null;
    if (effectivePolicyId && input.initializeBalances !== false) {
      initializedBalances = await initializeProratedBalancesForEmployee(tx, {
        organizationId,
        employeeId: existing.id,
        employmentTypeId: updatedProfile.employmentTypeId,
        employmentStatus: updatedProfile.employmentStatus,
        effectiveDate: rehireDateObj,
        leavePolicyId: effectivePolicyId,
        actorId: auth.userId,
        mode: 'REHIRE',
        episodeNumber: nextEpisode,
      });
    }

    await tx.employeeEmploymentHistory.create({
      data: {
        organizationId,
        employeeId: existing.id,
        changeType: 'REHIRED',
        effectiveDate: rehireDateObj,
        oldSnapshotJson: existing as unknown as Prisma.InputJsonValue,
        newSnapshotJson: {
          ...(updatedProfile as unknown as Record<string, unknown>),
          employmentEpisode: nextEpisode,
          initializedBalances,
        } as Prisma.InputJsonValue,
        reason: input.reason,
        changedById: auth.userId,
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_REHIRED',
      entityType: 'employee_profile',
      entityId: existing.id,
      oldValues: {
        employmentStatus: existing.employmentStatus,
        employmentEpisode: existing.employmentEpisode,
        lastWorkingDate: existing.lastWorkingDate,
      },
      newValues: {
        employmentStatus: updatedProfile.employmentStatus,
        employmentEpisode: nextEpisode,
        rehireDate: input.rehireDate,
        employeeId: finalEmployeeId,
        initializedBalances,
      },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { employee: updatedProfile, initializedBalances };
  });

  if (input.sendInvite) {
    await dispatchNotification({
      organizationId,
      eventKey: NOTIFICATION_EVENTS.SECURITY_ALERT,
      dedupeKey: `rehire-invite:${existing.id}:ep${result.employee.employmentEpisode}`,
      recipient: {
        userId: existing.user.id,
        email: existing.user.officialEmail,
        name: existing.legalName,
      },
      variables: {
        alertTitle: 'Welcome Back to ELMS — Reactivate Your Account',
        alertMessage: `Your rehire (${result.employee.employeeId}) is complete. Activate your account at ${env.APP_URL}/activate?token=${rawInviteToken} within 72 hours.`,
      },
      entityType: 'employee_profile',
      entityId: existing.id,
    });
  }

  return {
    ...result,
    ...(env.NODE_ENV !== 'production' && input.sendInvite ? { devActivationToken: rawInviteToken } : {}),
  };
}

export async function getEmployeeHistory(auth: AuthContext, scope: DataScope, employeeProfileId: string) {
  await getEmployeeDetail(auth, scope, employeeProfileId);
  return prisma.employeeEmploymentHistory.findMany({
    where: { organizationId: auth.organizationId, employeeId: employeeProfileId },
    orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
    include: {
      changedBy: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true } },
        },
      },
    },
  });
}
