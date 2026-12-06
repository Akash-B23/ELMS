import { DataScope, Prisma } from '@prisma/client';
import { PERMISSIONS } from '@elms/shared';
import { prisma } from '../config/prisma.js';
import type { AuthContext } from '../types/express.js';
import { ForbiddenError, NotFoundError } from './errors.js';

export function canReadSensitiveForEmployee(
  auth: AuthContext,
  target: { id: string; departmentId?: string | null; locationId?: string | null },
): boolean {
  if (target.id === auth.employeeProfileId) return true;
  const sensitiveScope = auth.permissions[PERMISSIONS.LEAVE_READ_SENSITIVE_REASON];
  if (!sensitiveScope || sensitiveScope === DataScope.SELF) return false;
  if (sensitiveScope === DataScope.ORGANIZATION) return true;
  if (sensitiveScope === DataScope.DEPARTMENT) {
    return Boolean(auth.departmentId && target.departmentId === auth.departmentId);
  }
  if (sensitiveScope === DataScope.LOCATION) {
    return Boolean(auth.locationId && target.locationId === auth.locationId);
  }
  if (sensitiveScope === DataScope.TEAM) {
    return true; // Caller already verified target is within TEAM scope
  }
  return false;
}

export function buildEmployeeScopeFilter(
  auth: AuthContext,
  scope: DataScope,
): Prisma.EmployeeProfileWhereInput {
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

export async function assertEmployeeInScope(
  auth: AuthContext,
  scope: DataScope,
  employeeProfileId: string,
) {
  const existsInOrg = await prisma.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId: auth.organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!existsInOrg) {
    throw new NotFoundError('Employee not found');
  }

  const accessible = await prisma.employeeProfile.findFirst({
    where: {
      id: employeeProfileId,
      organizationId: auth.organizationId,
      deletedAt: null,
      AND: [buildEmployeeScopeFilter(auth, scope)],
    },
  });
  if (!accessible) {
    throw new ForbiddenError('You do not have permission to access this employee record');
  }
  return accessible;
}
