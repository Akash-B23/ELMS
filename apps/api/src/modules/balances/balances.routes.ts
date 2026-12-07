import { Router, type Request } from 'express';
import { ERROR_CODES, PERMISSIONS } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import {
  approveEncashmentSchema,
  createBalanceAdjustmentSchema,
  createEncashmentSchema,
  employeeBalanceParamsSchema,
  encashmentParamsSchema,
  exportEncashmentsQuerySchema,
  listAdjustmentsQuerySchema,
  listEncashmentsQuerySchema,
  listLedgerQuerySchema,
  myBalancesQuerySchema,
  rejectEncashmentSchema,
  triggerAccrualJobSchema,
  triggerExpiryJobSchema,
  triggerYearEndJobSchema,
} from './balances.schema.js';
import {
  approveEncashmentRequest,
  createBalanceAdjustment,
  createEncashmentRequest,
  exportEncashmentsPayrollCsv,
  getBalancesForEmployee,
  getMyBalances,
  listBalanceAdjustments,
  listEncashmentRequests,
  listLedgerTransactions,
  rejectEncashmentRequest,
  triggerExpiryJob,
  triggerManualAccrualJob,
  triggerYearEndJob,
} from './balances.service.js';

function getIdempotencyKey(req: Request): string {
  const key = req.header('idempotency-key')?.trim();
  if (!key || key.length < 8 || key.length > 180) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Idempotency-Key header (8–180 chars) is required for this balance mutation',
    );
  }
  return key;
}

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

balancesRouter.get(
  '/adjustments',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ query: listAdjustmentsQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.validatedQuery as Parameters<typeof listBalanceAdjustments>[2];
      const { items, meta } = await listBalanceAdjustments(req.auth!, req.requiredScope!, query);
      sendSuccess(res, items, 200, meta);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.post(
  '/adjustments',
  requirePermission(PERMISSIONS.BALANCE_ADJUST),
  validateRequest({ body: createBalanceAdjustmentSchema }),
  async (req, res, next) => {
    try {
      const idempotencyKey = getIdempotencyKey(req);
      const data = await createBalanceAdjustment(req.auth!, req.body, idempotencyKey, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      sendSuccess(res, data, data.replayed ? 200 : 201);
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

balancesRouter.post(
  '/jobs/year-end',
  requirePermission(PERMISSIONS.BALANCE_ADJUST),
  validateRequest({ body: triggerYearEndJobSchema }),
  async (req, res, next) => {
    try {
      const summary = await triggerYearEndJob(req.auth!, req.body, {
        requestId: req.requestId,
      });
      sendSuccess(res, summary);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.post(
  '/jobs/expiry',
  requirePermission(PERMISSIONS.BALANCE_ADJUST),
  validateRequest({ body: triggerExpiryJobSchema }),
  async (req, res, next) => {
    try {
      const summary = await triggerExpiryJob(req.auth!, req.body, {
        requestId: req.requestId,
      });
      sendSuccess(res, summary);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.get(
  '/encashments',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ query: listEncashmentsQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.validatedQuery as Parameters<typeof listEncashmentRequests>[2];
      const { items, meta } = await listEncashmentRequests(req.auth!, req.requiredScope!, query);
      sendSuccess(res, items, 200, meta);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.get(
  '/encashments/export',
  requirePermission(PERMISSIONS.BALANCE_ENCASH_APPROVE),
  validateRequest({ query: exportEncashmentsQuerySchema }),
  async (req, res, next) => {
    try {
      const query = req.validatedQuery as Parameters<typeof exportEncashmentsPayrollCsv>[1];
      const result = await exportEncashmentsPayrollCsv(req.auth!, query, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="encashment-payroll-${result.batchRef}.csv"`,
      );
      res.status(200).send(result.csv);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.post(
  '/encashments',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ body: createEncashmentSchema }),
  async (req, res, next) => {
    try {
      const data = await createEncashmentRequest(req.auth!, req.body, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.post(
  '/encashments/:id/approve',
  requirePermission(PERMISSIONS.BALANCE_ENCASH_APPROVE),
  validateRequest({ params: encashmentParamsSchema, body: approveEncashmentSchema }),
  async (req, res, next) => {
    try {
      const idempotencyKey = getIdempotencyKey(req);
      const data = await approveEncashmentRequest(
        req.auth!,
        String(req.params.id),
        req.body,
        idempotencyKey,
        {
          ipAddress: req.ip,
          userAgent: req.header('user-agent'),
          requestId: req.requestId,
        },
      );
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
);

balancesRouter.post(
  '/encashments/:id/reject',
  requirePermission(PERMISSIONS.BALANCE_ENCASH_APPROVE),
  validateRequest({ params: encashmentParamsSchema, body: rejectEncashmentSchema }),
  async (req, res, next) => {
    try {
      const data = await rejectEncashmentRequest(req.auth!, String(req.params.id), req.body, {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  },
);
