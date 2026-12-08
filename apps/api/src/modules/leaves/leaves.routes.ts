import { Router } from 'express';
import multer from 'multer';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { uploadRateLimiter } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import { MAX_ATTACHMENT_BYTES } from '../../utils/storage.js';
import {
  addLeaveCommentController,
  calculatePreviewController,
  cancelLeaveController,
  createLeaveController,
  downloadLeaveAttachmentController,
  getLeaveDetailController,
  getLeaveHistoryController,
  listLeavesController,
  modifyLeaveController,
  submitDraftLeaveController,
  updateDraftLeaveController,
  uploadLeaveAttachmentController,
  withdrawLeaveController,
} from './leaves.controller.js';
import {
  calculatePreviewSchema,
  cancelLeaveSchema,
  createLeaveCommentSchema,
  createLeaveSchema,
  leaveAttachmentParamsSchema,
  listLeavesQuerySchema,
  modifyLeaveSchema,
  updateDraftLeaveSchema,
  withdrawLeaveSchema,
} from './leaves.schema.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});

export const leavesRouter = Router();

leavesRouter.use(authenticate, resolveTenant);

leavesRouter.post(
  '/calculate-preview',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ body: calculatePreviewSchema }),
  calculatePreviewController,
);

leavesRouter.post(
  '/',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ body: createLeaveSchema }),
  createLeaveController,
);

leavesRouter.get(
  '/',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ query: listLeavesQuerySchema }),
  listLeavesController,
);

leavesRouter.get(
  '/:id',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ params: uuidParamSchema }),
  getLeaveDetailController,
);

leavesRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ params: uuidParamSchema, body: updateDraftLeaveSchema }),
  updateDraftLeaveController,
);

leavesRouter.post(
  '/:id/submit',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ params: uuidParamSchema }),
  submitDraftLeaveController,
);

leavesRouter.post(
  '/:id/withdraw',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ params: uuidParamSchema, body: withdrawLeaveSchema }),
  withdrawLeaveController,
);

leavesRouter.post(
  '/:id/cancel',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ params: uuidParamSchema, body: cancelLeaveSchema }),
  cancelLeaveController,
);

leavesRouter.post(
  '/:id/modify',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  validateRequest({ params: uuidParamSchema, body: modifyLeaveSchema }),
  modifyLeaveController,
);

leavesRouter.get(
  '/:id/history',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ params: uuidParamSchema }),
  getLeaveHistoryController,
);

leavesRouter.post(
  '/:id/comments',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ params: uuidParamSchema, body: createLeaveCommentSchema }),
  addLeaveCommentController,
);

leavesRouter.post(
  '/:id/attachments',
  requirePermission(PERMISSIONS.LEAVE_APPLY),
  uploadRateLimiter,
  validateRequest({ params: uuidParamSchema }),
  upload.single('file'),
  uploadLeaveAttachmentController,
);

leavesRouter.get(
  '/:id/attachments/:attachmentId/download',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ params: leaveAttachmentParamsSchema }),
  downloadLeaveAttachmentController,
);
