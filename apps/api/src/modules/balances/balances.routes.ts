import { Router } from 'express';
import { PERMISSIONS } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/response.js';
import {
  employeeBalanceParamsSchema,
  listLedgerQuerySchema,
  myBalancesQuerySchema,
  triggerAccrualJobSchema,
} from './balances.schema.js';
import {
  getBalancesForEmployee,
  getMyBalances,
  listLedgerTransactions,
  triggerManualAccrualJob,
} from './balances.service.js';

export const balancesRouter = Router();

balancesRouter.use(authenticate, resolveTenant);

balancesRouter.get(
  '/me',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ query: myBalancesQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.validatedQuery as { year?: number };
      const data = await getMyBalances(req.auth!, req.requiredScope!, query.year);
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.get(
  '/employee/:employeeId',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ params: employeeBalanceParamsSchema, query: myBalancesQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.validatedQuery as { year?: number };
      const data = await getBalancesForEmployee(
        req.auth!,
        req.requiredScope!,
        String(req.params.employeeId),
        query.year,
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.get(
  '/ledger',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ query: listLedgerQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.validatedQuery as Parameters<typeof listLedgerTransactions>[2];
      const { items, meta } = await listLedgerTransactions(req.auth!, req.requiredScope!, query);
      sendSuccess(res, items, 200, meta);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.post(
  '/jobs/accrual',
  requirePermission(PERMISSIONS.POLICY_MANAGE),
  validateRequest({ body: triggerAccrualJobSchema }),
  async (req, res, next) => {
    try {
      const summary = await triggerManualAccrualJob(req.auth!, req.body, {
        requestId: req.requestId,
      });
      sendSuccess(res, summary);
    } catch (err) {
      next(err);
    }
  },
);
