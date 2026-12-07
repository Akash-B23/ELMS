import { Router } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  getPreferencesController,
  getUnreadCountController,
  listEmailLogsController,
  listNotificationsController,
  listTemplatesController,
  markAllNotificationsReadController,
  markNotificationReadController,
  updatePreferencesController,
  upsertTemplateController,
} from './notifications.controller.js';
import {
  listEmailLogsQuerySchema,
  listNotificationsQuerySchema,
  updatePreferencesSchema,
  upsertTemplateBodySchema,
  upsertTemplateParamsSchema,
} from './notifications.schema.js';

export const notificationsRouter = Router();

notificationsRouter.use(authenticate, resolveTenant);

notificationsRouter.get(
  '/',
  validateRequest({ query: listNotificationsQuerySchema }),
  listNotificationsController,
);

notificationsRouter.get('/unread-count', getUnreadCountController);

notificationsRouter.post('/read-all', markAllNotificationsReadController);

notificationsRouter.get('/preferences', getPreferencesController);

notificationsRouter.put(
  '/preferences',
  validateRequest({ body: updatePreferencesSchema }),
  updatePreferencesController,
);

notificationsRouter.get(
  '/templates',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  listTemplatesController,
);

notificationsRouter.put(
  '/templates/:eventKey',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ params: upsertTemplateParamsSchema, body: upsertTemplateBodySchema }),
  upsertTemplateController,
);

notificationsRouter.get(
  '/email-logs',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ query: listEmailLogsQuerySchema }),
  listEmailLogsController,
);

notificationsRouter.patch(
  '/:id/read',
  validateRequest({ params: uuidParamSchema }),
  markNotificationReadController,
);
