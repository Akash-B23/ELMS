import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import type { z } from 'zod';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { getBalancesForEmployee } from '../balances/balances.service.js';
import { myBalancesQuerySchema } from '../balances/balances.schema.js';
import {
  createEmployeeSchema,
  listEmployeesQuerySchema,
  offboardEmployeeSchema,
  offboardPreviewQuerySchema,
  rehireEmployeeSchema,
  runDeactivationJobSchema,
  transferEmployeeSchema,
  updateEmployeeSchema,
} from './employees.schema.js';
import * as employeeService from './employees.service.js';

export const employeesRouter = Router();
employeesRouter.use(authenticate, resolveTenant);

employeesRouter.get(
  '/',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  validateRequest({ query: listEmployeesQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof listEmployeesQuerySchema>;
    const { items, meta } = await employeeService.listEmployees(req.auth!, req.requiredScope!, query);
    sendSuccess(res, items, 200, meta);
  },
);

employeesRouter.post(
  '/',
  requirePermission(PERMISSIONS.EMPLOYEE_WRITE),
  validateRequest({ body: createEmployeeSchema }),
  async (req: Request, res: Response) => {
    const result = await employeeService.createEmployee(req.auth!, req.body, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    sendSuccess(res, result, 201);
  },
);

employeesRouter.post(
  '/jobs/offboard-deactivate',
  requirePermission(PERMISSIONS.EMPLOYEE_LIFECYCLE),
  validateRequest({ body: runDeactivationJobSchema }),
  async (req: Request, res: Response) => {
    const result = await employeeService.processScheduledOffboardingDeactivations(
      req.auth!,
      req.body.asOfTime,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  },
);

employeesRouter.get(
  '/:id',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  validateRequest({ params: uuidParamSchema }),
  async (req: Request, res: Response) => {
    const detail = await employeeService.getEmployeeDetail(req.auth!, req.requiredScope!, String(req.params.id));
    sendSuccess(res, detail);
  },
);

employeesRouter.patch(
  '/:id',
  requirePermission(PERMISSIONS.EMPLOYEE_WRITE),
  validateRequest({ params: uuidParamSchema, body: updateEmployeeSchema }),
  async (req: Request, res: Response) => {
    const updated = await employeeService.updateEmployee(
      req.auth!,
      req.requiredScope!,
      String(req.params.id),
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      },
    );
    sendSuccess(res, updated);
  },
);

employeesRouter.post(
  '/:id/transfer',
  requirePermission(PERMISSIONS.EMPLOYEE_LIFECYCLE),
  validateRequest({ params: uuidParamSchema, body: transferEmployeeSchema }),
  async (req: Request, res: Response) => {
    const updated = await employeeService.transferEmployee(
      req.auth!,
      String(req.params.id),
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      },
    );
    sendSuccess(res, updated);
  },
);

employeesRouter.get(
  '/:id/offboard-preview',
  requirePermission(PERMISSIONS.EMPLOYEE_LIFECYCLE),
  validateRequest({ params: uuidParamSchema, query: offboardPreviewQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof offboardPreviewQuerySchema>;
    const preview = await employeeService.getOffboardPreview(
      req.auth!,
      String(req.params.id),
      query.lastWorkingDate,
    );
    sendSuccess(res, preview);
  },
);

employeesRouter.post(
  '/:id/offboard',
  requirePermission(PERMISSIONS.EMPLOYEE_LIFECYCLE),
  validateRequest({ params: uuidParamSchema, body: offboardEmployeeSchema }),
  async (req: Request, res: Response) => {
    const result = await employeeService.offboardEmployee(
      req.auth!,
      String(req.params.id),
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      },
    );
    sendSuccess(res, result);
  },
);

employeesRouter.post(
  '/:id/rehire',
  requirePermission(PERMISSIONS.EMPLOYEE_LIFECYCLE),
  validateRequest({ params: uuidParamSchema, body: rehireEmployeeSchema }),
  async (req: Request, res: Response) => {
    const result = await employeeService.rehireEmployee(
      req.auth!,
      String(req.params.id),
      req.body,
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      },
    );
    sendSuccess(res, result);
  },
);

employeesRouter.get(
  '/:id/history',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  validateRequest({ params: uuidParamSchema }),
  async (req: Request, res: Response) => {
    const history = await employeeService.getEmployeeHistory(req.auth!, req.requiredScope!, String(req.params.id));
    sendSuccess(res, history);
  },
);

employeesRouter.get(
  '/:id/balances',
  requirePermission(PERMISSIONS.BALANCE_READ),
  validateRequest({ params: uuidParamSchema, query: myBalancesQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as { year?: number };
    const balances = await getBalancesForEmployee(
      req.auth!,
      req.requiredScope!,
      String(req.params.id),
      query.year,
    );
    sendSuccess(res, balances);
  },
);
