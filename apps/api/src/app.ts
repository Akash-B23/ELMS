import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { ERROR_CODES } from '@elms/shared';
import { env } from './config/env.js';
import { openApiSpec } from './config/openapi.js';
import { assignRequestId, httpLogger } from './middleware/requestContext.js';
import { csrfProtection } from './middleware/csrf.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { healthRouter } from './modules/health/health.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { organizationsRouter, orgStructureRouter } from './modules/organizations/organizations.routes.js';
import { rolesRouter } from './modules/roles/roles.routes.js';
import { employeesRouter } from './modules/employees/employees.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { adminLeaveTypesRouter, leaveTypesPublicRouter } from './modules/leave-types/leave-types.routes.js';
import {
  calendarsPublicRouter,
  holidayCalendarsRouter,
  workingCalendarsRouter,
} from './modules/calendars/calendars.routes.js';
import { adminPoliciesRouter } from './modules/policies/policies.routes.js';
import { adminWorkflowsRouter } from './modules/workflows/workflows.routes.js';
import { leavesRouter } from './modules/leaves/leaves.routes.js';
import { approvalsRouter } from './modules/approvals/approvals.routes.js';
import { balancesRouter } from './modules/balances/balances.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { importsRouter } from './modules/imports/imports.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(assignRequestId);
  app.use(httpLogger);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", env.APP_URL, env.API_URL],
          frameAncestors: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    }),
  );
  app.use(
    cors({
      origin: env.APP_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser(env.COOKIE_SECRET));
  app.use('/api/v1', apiRateLimiter);
  app.use('/api/v1', csrfProtection);

  const swaggerEnabled = env.ENABLE_SWAGGER ?? env.NODE_ENV !== 'production';
  if (swaggerEnabled) {
    app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }
  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/organizations', organizationsRouter);
  app.use('/api/v1/admin/structure', orgStructureRouter);
  app.use('/api/v1/roles', rolesRouter);
  app.use('/api/v1/employees', employeesRouter);
  app.use('/api/v1/audit-logs', auditRouter);
  app.use('/api/v1/leave-types', leaveTypesPublicRouter);
  app.use('/api/v1/admin/leave-types', adminLeaveTypesRouter);
  app.use('/api/v1/admin/working-calendars', workingCalendarsRouter);
  app.use('/api/v1/admin/holiday-calendars', holidayCalendarsRouter);
  app.use('/api/v1/calendars', calendarsPublicRouter);
  app.use('/api/v1/admin/leave-policies', adminPoliciesRouter);
  app.use('/api/v1/admin/workflows', adminWorkflowsRouter);
  app.use('/api/v1/leaves', leavesRouter);
  app.use('/api/v1/approvals', approvalsRouter);
  app.use('/api/v1/balances', balancesRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/imports', importsRouter);
  app.use('/api/v1/reports', reportsRouter);

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: `Route ${req.method} ${req.originalUrl} not found`,
        requestId: req.requestId,
      },
    });
  });

  app.use(errorHandler);

  return app;
}
