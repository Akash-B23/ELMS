import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/response.js';
import {
  assignPolicySchema,
  createPolicySchema,
  policyVersionInputSchema,
  policyVersionParamsSchema,
  updatePolicySchema,
} from './policies.schema.js';
import * as policiesService from './policies.service.js';

export const adminPoliciesRouter = Router();
adminPoliciesRouter.use(authenticate, resolveTenant, requirePermission(PERMISSIONS.POLICY_MANAGE));

adminPoliciesRouter.get('/', async (req: Request, res: Response) => {
  const items = await policiesService.listPolicies(req.auth!.organizationId);
  sendSuccess(res, items);
});

adminPoliciesRouter.post(
  '/',
  validateRequest({ body: createPolicySchema }),
  async (req: Request, res: Response) => {
    const created = await policiesService.createPolicy(req.auth!, req.body, { requestId: req.requestId });
    sendSuccess(res, created, 201);
  },
);

adminPoliciesRouter.get(
  '/:id',
  validateRequest({ params: uuidParamSchema }),
  async (req: Request, res: Response) => {
    const detail = await policiesService.getPolicyDetail(req.auth!.organizationId, String(req.params.id));
    sendSuccess(res, detail);
  },
);

adminPoliciesRouter.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updatePolicySchema }),
  async (req: Request, res: Response) => {
    const updated = await policiesService.updatePolicy(req.auth!, String(req.params.id), req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, updated);
  },
);

adminPoliciesRouter.post(
  '/:id/versions',
  validateRequest({ params: uuidParamSchema, body: policyVersionInputSchema }),
  async (req: Request, res: Response) => {
    const version = await policiesService.createPolicyVersion(req.auth!, String(req.params.id), req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, version, 201);
  },
);

adminPoliciesRouter.put(
  '/:id/versions/:versionId',
  validateRequest({ params: policyVersionParamsSchema, body: policyVersionInputSchema }),
  async (req: Request, res: Response) => {
    const updated = await policiesService.updateDraftPolicyVersion(
      req.auth!,
      String(req.params.id),
      String(req.params.versionId),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  },
);

adminPoliciesRouter.post(
  '/:id/versions/:versionId/activate',
  validateRequest({ params: policyVersionParamsSchema }),
  async (req: Request, res: Response) => {
    const activated = await policiesService.activatePolicyVersion(
      req.auth!,
      String(req.params.id),
      String(req.params.versionId),
      { requestId: req.requestId },
    );
    sendSuccess(res, activated);
  },
);

adminPoliciesRouter.post(
  '/:id/assign',
  validateRequest({ params: uuidParamSchema, body: assignPolicySchema }),
  async (req: Request, res: Response) => {
    const result = await policiesService.assignPolicy(req.auth!, String(req.params.id), req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, result);
  },
);

adminPoliciesRouter.get(
  '/:id/resolve',
  validateRequest({ params: uuidParamSchema }),
  async (req: Request, res: Response) => {
    const dateStr = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);
    const resolved = await policiesService.resolveVersionAtDate(
      req.auth!.organizationId,
      String(req.params.id),
      new Date(`${dateStr}T00:00:00.000Z`),
    );
    sendSuccess(res, resolved);
  },
);
