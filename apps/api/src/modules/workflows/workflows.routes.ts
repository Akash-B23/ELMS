import { Router } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  createWorkflowController,
  getWorkflowDetailController,
  listWorkflowsController,
  toggleWorkflowStatusController,
  updateWorkflowController,
} from './workflows.controller.js';
import {
  createWorkflowSchema,
  toggleWorkflowStatusSchema,
  updateWorkflowSchema,
} from './workflows.schema.js';

export const adminWorkflowsRouter = Router();

adminWorkflowsRouter.use(authenticate, resolveTenant, requirePermission(PERMISSIONS.POLICY_MANAGE));

adminWorkflowsRouter.get('/', listWorkflowsController);

adminWorkflowsRouter.get(
  '/:id',
  validateRequest({ params: uuidParamSchema }),
  getWorkflowDetailController,
);

adminWorkflowsRouter.post(
  '/',
  validateRequest({ body: createWorkflowSchema }),
  createWorkflowController,
);

adminWorkflowsRouter.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateWorkflowSchema }),
  updateWorkflowController,
);

adminWorkflowsRouter.patch(
  '/:id/status',
  validateRequest({ params: uuidParamSchema, body: toggleWorkflowStatusSchema }),
  toggleWorkflowStatusController,
);
