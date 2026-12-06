import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { AccountStatus, DataScope } from '@prisma/client';
import { SYSTEM_ROLES, type PermissionCode } from '@elms/shared';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export interface AccessTokenPayload {
  sub: string;
  orgId: string;
  sessionId: string;
  type: 'access';
}

const SCOPE_RANK: Record<DataScope, number> = {
  SELF: 1,
  TEAM: 2,
  DEPARTMENT: 3,
  LOCATION: 4,
  ORGANIZATION: 5,
};

function higherScope(a: DataScope | undefined, b: DataScope): DataScope {
  if (!a) return b;
  return SCOPE_RANK[b] > SCOPE_RANK[a] ? b : a;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.header('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieToken = req.cookies?.elms_access as string | undefined;
  const token = bearerToken || cookieToken;

  if (!token) {
    throw new UnauthorizedError('Missing authentication token');
  }

  let payload: AccessTokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired access token');
  }

  if (payload.type !== 'access') {
    throw new UnauthorizedError('Invalid token type');
  }

  const user = await prisma.user.findFirst({
    where: {
      id: payload.sub,
      organizationId: payload.orgId,
      deletedAt: null,
    },
    include: {
      employeeProfile: {
        select: {
          id: true,
          departmentId: true,
          locationId: true,
          employmentStatus: true,
        },
      },
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: {
                include: { permission: true },
              },
            },
          },
        },
      },
    },
  });

  if (!user || user.status !== AccountStatus.ACTIVE) {
    throw new UnauthorizedError('Account is inactive or unavailable');
  }

  const session = await prisma.userSession.findFirst({
    where: {
      id: payload.sessionId,
      userId: user.id,
      organizationId: user.organizationId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
  });

  if (!session) {
    throw new UnauthorizedError('Session has been revoked or expired');
  }

  const permissions: Record<string, DataScope> = {};
  const roleCodes: string[] = [];

  for (const ur of user.userRoles) {
    roleCodes.push(ur.role.code);
    for (const rp of ur.role.rolePermissions) {
      const effectiveScope = ur.scopeOverride ?? rp.scope;
      permissions[rp.permission.code] = higherScope(permissions[rp.permission.code], effectiveScope);
    }
  }

  req.auth = {
    userId: user.id,
    organizationId: user.organizationId,
    sessionId: session.id,
    employeeProfileId: user.employeeProfile?.id ?? null,
    departmentId: user.employeeProfile?.departmentId ?? null,
    locationId: user.employeeProfile?.locationId ?? null,
    roles: roleCodes,
    permissions,
  };

  next();
}

export async function resolveTenant(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError();
  }

  const headerOrgId = req.header('x-organization-id');
  if (headerOrgId && headerOrgId !== req.auth.organizationId) {
    if (!env.MULTI_ORG_ENABLED || !req.auth.roles.includes(SYSTEM_ROLES.SUPER_ADMIN)) {
      throw new ForbiddenError('Cross-organization switching is not permitted');
    }
    const targetOrg = await prisma.organization.findFirst({
      where: { id: headerOrgId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!targetOrg) {
      throw new ForbiddenError('Target organization not found or inactive');
    }
    req.auth.organizationId = targetOrg.id;
  }

  next();
}

export function requirePermission(permission: PermissionCode | string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      throw new UnauthorizedError();
    }
    const scope = req.auth.permissions[permission];
    if (!scope) {
      throw new ForbiddenError(`Missing required permission: ${permission}`);
    }
    req.requiredScope = scope;
    next();
  };
}

export function requireAnyPermission(...permissions: Array<PermissionCode | string>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      throw new UnauthorizedError();
    }
    for (const permission of permissions) {
      const scope = req.auth.permissions[permission];
      if (scope) {
        req.requiredScope = scope;
        next();
        return;
      }
    }
    throw new ForbiddenError(`Missing required permission: ${permissions.join(' or ')}`);
  };
}
