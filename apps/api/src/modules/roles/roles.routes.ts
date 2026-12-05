import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { DataScope } from '@prisma/client';
import { DATA_SCOPES, PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { BusinessRuleError, NotFoundError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';

const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(64).toUpperCase().regex(/^[A-Z0-9_]+$/),
  description: z.string().trim().max(300).optional(),
});

const updateRolePermissionsSchema = z.object({
  permissions: z.array(
    z.object({
      permissionCode: z.string().trim().min(1),
      scope: z.enum(DATA_SCOPES),
    }),
  ),
});

const assignUserRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()).min(1),
});

export const rolesRouter = Router();
rolesRouter.use(authenticate, resolveTenant);

rolesRouter.get('/permissions', requirePermission(PERMISSIONS.ROLE_MANAGE), async (_req: Request, res: Response) => {
  const perms = await prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  sendSuccess(res, perms);
});

rolesRouter.get('/', requirePermission(PERMISSIONS.ROLE_MANAGE), async (req: Request, res: Response) => {
  const roles = await prisma.role.findMany({
    where: { organizationId: req.auth!.organizationId },
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    include: {
      rolePermissions: {
        include: { permission: true },
      },
      _count: { select: { userRoles: true } },
    },
  });
  sendSuccess(res, roles);
});

rolesRouter.post(
  '/',
  requirePermission(PERMISSIONS.ROLE_MANAGE),
  validateRequest({ body: createRoleSchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const created = await prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: { organizationId, ...req.body, isSystem: false },
      });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'ROLE_CREATED',
        entityType: 'role',
        entityId: role.id,
        newValues: role,
        requestId: req.requestId,
      });
      return role;
    });
    sendSuccess(res, created, 201);
  },
);

rolesRouter.put(
  '/:id/permissions',
  requirePermission(PERMISSIONS.ROLE_MANAGE),
  validateRequest({ params: uuidParamSchema, body: updateRolePermissionsSchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const role = await prisma.role.findFirst({
      where: { id: String(req.params.id), organizationId },
      include: { rolePermissions: { include: { permission: true } } },
    });
    if (!role) throw new NotFoundError('Role not found');

    const catalog = await prisma.permission.findMany();
    const byCode = new Map(catalog.map((p) => [p.code, p.id]));

    for (const item of req.body.permissions as Array<{ permissionCode: string; scope: DataScope }>) {
      if (!byCode.has(item.permissionCode)) {
        throw new BusinessRuleError(`Unknown permission code: ${item.permissionCode}`);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      if (req.body.permissions.length > 0) {
        await tx.rolePermission.createMany({
          data: (req.body.permissions as Array<{ permissionCode: string; scope: DataScope }>).map((item) => ({
            roleId: role.id,
            permissionId: byCode.get(item.permissionCode)!,
            scope: item.scope,
          })),
        });
      }
      const next = await tx.role.findUnique({
        where: { id: role.id },
        include: { rolePermissions: { include: { permission: true } } },
      });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'ROLE_PERMISSIONS_UPDATED',
        entityType: 'role',
        entityId: role.id,
        oldValues: role.rolePermissions.map((rp) => ({ code: rp.permission.code, scope: rp.scope })),
        newValues: req.body.permissions,
        requestId: req.requestId,
      });
      return next;
    });

    sendSuccess(res, updated);
  },
);

rolesRouter.put(
  '/users/:id/roles',
  requirePermission(PERMISSIONS.ROLE_MANAGE),
  validateRequest({ params: uuidParamSchema, body: assignUserRolesSchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const targetUserId = String(req.params.id);

    const user = await prisma.user.findFirst({
      where: { id: targetUserId, organizationId, deletedAt: null },
      include: { userRoles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundError('User not found');

    const validRoles = await prisma.role.findMany({
      where: { organizationId, id: { in: req.body.roleIds } },
    });
    if (validRoles.length !== req.body.roleIds.length) {
      throw new BusinessRuleError('One or more roles do not belong to this organization');
    }

    await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: user.id, organizationId } });
      await tx.userRole.createMany({
        data: validRoles.map((r) => ({
          organizationId,
          userId: user.id,
          roleId: r.id,
          assignedById: req.auth!.userId,
        })),
      });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'USER_ROLES_UPDATED',
        entityType: 'user',
        entityId: user.id,
        oldValues: user.userRoles.map((ur) => ur.role.code),
        newValues: validRoles.map((r) => r.code),
        requestId: req.requestId,
      });
    });

    sendSuccess(res, { userId: user.id, roles: validRoles.map((r) => ({ id: r.id, code: r.code, name: r.name })) });
  },
);
