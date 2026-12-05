import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import type { z } from 'zod';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/response.js';
import {
  createEmployeeSchema,
  listEmployeesQuerySchema,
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

employeesRouter.get(
  '/:id/history',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  validateRequest({ params: uuidParamSchema }),
  async (req: Request, res: Response) => {
    const history = await employeeService.getEmployeeHistory(req.auth!, req.requiredScope!, String(req.params.id));
    sendSuccess(res, history);
  },
);
