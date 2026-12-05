import { z } from 'zod';
import { paginationQuerySchema } from '@elms/shared';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { PERMISSIONS } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { buildPaginationMeta, sendSuccess } from '../../utils/response.js';

const auditQuerySchema = paginationQuerySchema.extend({
  entityType: z.string().trim().optional(),
  action: z.string().trim().optional(),
  actorId: z.string().uuid().optional(),
});

export const auditRouter = Router();

auditRouter.use(authenticate, resolveTenant);

auditRouter.get(
  '/',
  requirePermission(PERMISSIONS.AUDIT_READ),
  validateRequest({ query: auditQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof auditQuerySchema>;
    const organizationId = req.auth!.organizationId;

    const where = {
      organizationId,
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' as const } } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.search
        ? {
            OR: [
              { action: { contains: query.search, mode: 'insensitive' as const } },
              { entityType: { contains: query.search, mode: 'insensitive' as const } },
              { entityId: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        include: {
          actor: {
            select: {
              id: true,
              officialEmail: true,
              employeeProfile: { select: { legalName: true, employeeId: true } },
            },
          },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    sendSuccess(res, items, 200, buildPaginationMeta(query.page, query.limit, total));
  },
);
