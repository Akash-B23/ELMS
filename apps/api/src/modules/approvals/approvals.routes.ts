import { Router } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { authenticate, requireAnyPermission, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  approveAssignmentController,
  approveModificationController,
  createDelegationController,
  getTeamOverviewController,
  listApprovalHistoryController,
  listApproverDirectoryController,
  listDelegationsController,
  listPendingApprovalsController,
  listPendingModificationsController,
  reassignAssignmentController,
  rejectAssignmentController,
  rejectModificationController,
  requestInfoAssignmentController,
  revokeDelegationController,
  triggerSlaEscalationController,
  updateDelegationController,
} from './approvals.controller.js';
import {
  approveDecisionSchema,
  assignmentIdParamSchema,
  createDelegationSchema,
  listApprovalsQuerySchema,
  modificationRequestParamSchema,
  reassignApprovalSchema,
  rejectDecisionSchema,
  requestInfoSchema,
  updateDelegationSchema,
} from './approvals.schema.js';

export const approvalsRouter = Router();

approvalsRouter.use(authenticate, resolveTenant);

approvalsRouter.get(
  '/pending',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ query: listApprovalsQuerySchema }),
  listPendingApprovalsController,
);

approvalsRouter.get(
  '/modifications',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  listPendingModificationsController,
);

approvalsRouter.post(
  '/modifications/:requestId/approve',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ params: modificationRequestParamSchema, body: approveDecisionSchema }),
  approveModificationController,
);

approvalsRouter.post(
  '/modifications/:requestId/reject',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ params: modificationRequestParamSchema, body: rejectDecisionSchema }),
  rejectModificationController,
);

approvalsRouter.get(
  '/history',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ query: listApprovalsQuerySchema }),
  listApprovalHistoryController,
);

approvalsRouter.get(
  '/team-overview',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  getTeamOverviewController,
);

approvalsRouter.get(
  '/approvers',
  requireAnyPermission(
    PERMISSIONS.DELEGATION_MANAGE,
    PERMISSIONS.POLICY_MANAGE,
    PERMISSIONS.LEAVE_REASSIGN_APPROVAL,
  ),
  listApproverDirectoryController,
);

approvalsRouter.post(
  '/jobs/escalate',
  requirePermission(PERMISSIONS.LEAVE_REASSIGN_APPROVAL),
  triggerSlaEscalationController,
);

approvalsRouter.get(
  '/delegations',
  requirePermission(PERMISSIONS.DELEGATION_MANAGE),
  listDelegationsController,
);

approvalsRouter.post(
  '/delegations',
  requirePermission(PERMISSIONS.DELEGATION_MANAGE),
  validateRequest({ body: createDelegationSchema }),
  createDelegationController,
);

approvalsRouter.patch(
  '/delegations/:id',
  requirePermission(PERMISSIONS.DELEGATION_MANAGE),
  validateRequest({ params: uuidParamSchema, body: updateDelegationSchema }),
  updateDelegationController,
);

approvalsRouter.delete(
  '/delegations/:id',
  requirePermission(PERMISSIONS.DELEGATION_MANAGE),
  validateRequest({ params: uuidParamSchema }),
  revokeDelegationController,
);

approvalsRouter.post(
  '/:assignmentId/approve',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ params: assignmentIdParamSchema, body: approveDecisionSchema }),
  approveAssignmentController,
);

approvalsRouter.post(
  '/:assignmentId/reject',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ params: assignmentIdParamSchema, body: rejectDecisionSchema }),
  rejectAssignmentController,
);

approvalsRouter.post(
  '/:assignmentId/request-info',
  requirePermission(PERMISSIONS.LEAVE_APPROVE),
  validateRequest({ params: assignmentIdParamSchema, body: requestInfoSchema }),
  requestInfoAssignmentController,
);

approvalsRouter.post(
  '/:assignmentId/reassign',
  requirePermission(PERMISSIONS.LEAVE_REASSIGN_APPROVAL),
  validateRequest({ params: assignmentIdParamSchema, body: reassignApprovalSchema }),
  reassignAssignmentController,
);
