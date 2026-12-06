import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import type { z } from 'zod';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { buildPaginationMeta, sendSuccess } from '../../utils/response.js';
import {
  createLeaveTypeSchema,
  listLeaveTypesQuerySchema,
  toggleLeaveTypeStatusSchema,
  updateLeaveTypeSchema,
} from './leave-types.schema.js';
import * as leaveTypesService from './leave-types.service.js';

export const adminLeaveTypesRouter = Router();
adminLeaveTypesRouter.use(authenticate, resolveTenant, requirePermission(PERMISSIONS.LEAVE_TYPE_MANAGE));

adminLeaveTypesRouter.get(
  '/',
  validateRequest({ query: listLeaveTypesQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof listLeaveTypesQuerySchema>;
    const { items, meta } = await leaveTypesService.listLeaveTypes(req.auth!.organizationId, query);
    sendSuccess(res, items, 200, meta);
  },
);

adminLeaveTypesRouter.post(
  '/',
  validateRequest({ body: createLeaveTypeSchema }),
  async (req: Request, res: Response) => {
    const created = await leaveTypesService.createLeaveType(req.auth!, req.body, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    sendSuccess(res, created, 201);
  },
);

adminLeaveTypesRouter.post('/seed-defaults', async (req: Request, res: Response) => {
  const result = await leaveTypesService.seedDefaultLeaveTypes(req.auth!);
  sendSuccess(res, result);
});

adminLeaveTypesRouter.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateLeaveTypeSchema }),
  async (req: Request, res: Response) => {
    const updated = await leaveTypesService.updateLeaveType(req.auth!, String(req.params.id), req.body, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    sendSuccess(res, updated);
  },
);

adminLeaveTypesRouter.patch(
  '/:id/status',
  validateRequest({ params: uuidParamSchema, body: toggleLeaveTypeStatusSchema }),
  async (req: Request, res: Response) => {
    const updated = await leaveTypesService.toggleLeaveTypeStatus(
      req.auth!,
      String(req.params.id),
      req.body.isActive,
      req.body.reason,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      },
    );
    sendSuccess(res, updated);
  },
);

// Public authenticated active leave types list for self-service
export const leaveTypesPublicRouter = Router();
leaveTypesPublicRouter.use(authenticate, resolveTenant);
leaveTypesPublicRouter.get('/', async (req: Request, res: Response) => {
  const { items, meta } = await leaveTypesService.listLeaveTypes(req.auth!.organizationId, {
    page: 1,
    limit: 100,
    sortOrder: 'asc',
    isActive: true,
  });
  sendSuccess(res, items, 200, meta ?? buildPaginationMeta(1, 100, items.length));
});
