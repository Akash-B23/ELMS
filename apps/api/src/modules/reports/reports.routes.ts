import { Router } from 'express';
import { PERMISSIONS } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import {
  absenceTrendsQuerySchema,
  createExportBodySchema,
  departmentSummaryQuerySchema,
  encashmentReportQuerySchema,
  exportJobParamsSchema,
  listExportsQuerySchema,
  pendingApprovalsReportQuerySchema,
  personalStatementQuerySchema,
  teamUtilizationQuerySchema,
  utilizationQuerySchema,
} from './reports.schema.js';
import {
  createExportHandler,
  downloadExportHandler,
  getAbsenceTrendsHandler,
  getDepartmentSummaryHandler,
  getEncashmentHandler,
  getExportDetailHandler,
  getPendingApprovalsHandler,
  getPersonalStatementHandler,
  getTeamUtilizationHandler,
  getUtilizationHandler,
  listExportsHandler,
} from './reports.controller.js';

export const reportsRouter = Router();

reportsRouter.use(authenticate, resolveTenant);

reportsRouter.get(
  '/personal-statement',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: personalStatementQuerySchema }),
  getPersonalStatementHandler,
);

reportsRouter.get(
  '/utilization',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: utilizationQuerySchema }),
  getUtilizationHandler,
);

reportsRouter.get(
  '/team-utilization',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: teamUtilizationQuerySchema }),
  getTeamUtilizationHandler,
);

reportsRouter.get(
  '/department-summary',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: departmentSummaryQuerySchema }),
  getDepartmentSummaryHandler,
);

reportsRouter.get(
  '/absence-trends',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: absenceTrendsQuerySchema }),
  getAbsenceTrendsHandler,
);

reportsRouter.get(
  '/pending-approvals',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: pendingApprovalsReportQuerySchema }),
  getPendingApprovalsHandler,
);

reportsRouter.get(
  '/encashment',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: encashmentReportQuerySchema }),
  getEncashmentHandler,
);

reportsRouter.post(
  '/export',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ body: createExportBodySchema }),
  createExportHandler,
);

reportsRouter.get(
  '/exports',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ query: listExportsQuerySchema }),
  listExportsHandler,
);

reportsRouter.get(
  '/exports/:jobId',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ params: exportJobParamsSchema }),
  getExportDetailHandler,
);

reportsRouter.get(
  '/exports/:jobId/download',
  requirePermission(PERMISSIONS.REPORT_READ),
  validateRequest({ params: exportJobParamsSchema }),
  downloadExportHandler,
);
