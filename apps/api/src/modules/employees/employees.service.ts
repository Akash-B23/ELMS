import {
  AccountStatus,
  DataScope,
  Prisma,
  RelationshipType,
  TokenPurpose,
} from '@prisma/client';
import { ERROR_CODES, SYSTEM_ROLES } from '@elms/shared';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { generateRandomToken, sha256 } from '../../utils/crypto.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { checkReportingCycle } from '../../engines/approval-workflow/resolver.js';
import type { createEmployeeSchema, listEmployeesQuerySchema, updateEmployeeSchema } from './employees.schema.js';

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

  // Validate tenant-owned foreign keys
  const [dept, desig, loc, empType] = await Promise.all([
    prisma.department.findFirst({ where: { id: input.departmentId, organizationId, deletedAt: null } }),
    prisma.designation.findFirst({ where: { id: input.designationId, organizationId, deletedAt: null } }),
    prisma.location.findFirst({ where: { id: input.locationId, organizationId, deletedAt: null } }),
    prisma.employmentType.findFirst({ where: { id: input.employmentTypeId, organizationId, deletedAt: null } }),
  ]);
  if (!dept || !desig || !loc || !empType) {
    throw new BusinessRuleError('Invalid department, designation, location, or employment type for organization');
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
        timezone: input.timezone,
      },
      include: {
        department: { select: { id: true, name: true, code: true } },
        designation: { select: { id: true, name: true, code: true } },
        location: { select: { id: true, name: true, code: true } },
        employmentType: { select: { id: true, name: true, code: true } },
      },
    });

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
        newSnapshotJson: profile as unknown as Prisma.InputJsonValue,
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
      newValues: { employeeId: profile.employeeId, officialEmail: profile.officialEmail },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return profile;
  });

  return {
    employee: created,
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
