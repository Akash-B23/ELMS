import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, uuidParamSchema } from '@elms/shared';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/response.js';
import {
  assignCalendarSchema,
  calendarHolidayParamsSchema,
  createHolidayCalendarSchema,
  createHolidaySchema,
  createWorkingCalendarSchema,
  importHolidayCsvSchema,
  teamCalendarQuerySchema,
  updateHolidayCalendarSchema,
  updateWorkingCalendarSchema,
} from './calendars.schema.js';
import * as calendarsService from './calendars.service.js';

export const workingCalendarsRouter = Router();
workingCalendarsRouter.use(authenticate, resolveTenant, requirePermission(PERMISSIONS.CALENDAR_MANAGE));

workingCalendarsRouter.get('/', async (req: Request, res: Response) => {
  const items = await calendarsService.listWorkingCalendars(req.auth!.organizationId);
  sendSuccess(res, items);
});

workingCalendarsRouter.post(
  '/',
  validateRequest({ body: createWorkingCalendarSchema }),
  async (req: Request, res: Response) => {
    const created = await calendarsService.createWorkingCalendar(req.auth!, req.body, { requestId: req.requestId });
    sendSuccess(res, created, 201);
  },
);

workingCalendarsRouter.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateWorkingCalendarSchema }),
  async (req: Request, res: Response) => {
    const updated = await calendarsService.updateWorkingCalendar(
      req.auth!,
      String(req.params.id),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  },
);

workingCalendarsRouter.post(
  '/:id/assign',
  validateRequest({ params: uuidParamSchema, body: assignCalendarSchema }),
  async (req: Request, res: Response) => {
    const result = await calendarsService.assignWorkingCalendar(
      req.auth!,
      String(req.params.id),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  },
);

// --- Admin Holiday Calendars ---
export const holidayCalendarsRouter = Router();
holidayCalendarsRouter.use(authenticate, resolveTenant, requirePermission(PERMISSIONS.CALENDAR_MANAGE));

holidayCalendarsRouter.get('/', async (req: Request, res: Response) => {
  const year = typeof req.query.year === 'string' ? Number(req.query.year) : undefined;
  const items = await calendarsService.listHolidayCalendars(
    req.auth!.organizationId,
    year && !Number.isNaN(year) ? year : undefined,
  );
  sendSuccess(res, items);
});

holidayCalendarsRouter.post(
  '/',
  validateRequest({ body: createHolidayCalendarSchema }),
  async (req: Request, res: Response) => {
    const created = await calendarsService.createHolidayCalendar(req.auth!, req.body, { requestId: req.requestId });
    sendSuccess(res, created, 201);
  },
);

holidayCalendarsRouter.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateHolidayCalendarSchema }),
  async (req: Request, res: Response) => {
    const updated = await calendarsService.updateHolidayCalendar(req.auth!, String(req.params.id), req.body);
    sendSuccess(res, updated);
  },
);

holidayCalendarsRouter.post(
  '/:id/holidays',
  validateRequest({ params: uuidParamSchema, body: createHolidaySchema }),
  async (req: Request, res: Response) => {
    const created = await calendarsService.addHoliday(req.auth!, String(req.params.id), req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, created, 201);
  },
);

holidayCalendarsRouter.delete(
  '/:id/holidays/:holidayId',
  validateRequest({ params: calendarHolidayParamsSchema }),
  async (req: Request, res: Response) => {
    const result = await calendarsService.deleteHoliday(
      req.auth!,
      String(req.params.id),
      String(req.params.holidayId),
    );
    sendSuccess(res, result);
  },
);

holidayCalendarsRouter.post(
  '/:id/import',
  validateRequest({ params: uuidParamSchema, body: importHolidayCsvSchema }),
  async (req: Request, res: Response) => {
    const result = await calendarsService.importHolidaysFromCsv(
      req.auth!,
      String(req.params.id),
      req.body.csvContent,
      req.body.skipErrors,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  },
);

holidayCalendarsRouter.post(
  '/:id/assign',
  validateRequest({ params: uuidParamSchema, body: assignCalendarSchema }),
  async (req: Request, res: Response) => {
    const result = await calendarsService.assignHolidayCalendar(
      req.auth!,
      String(req.params.id),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  },
);

// --- Authenticated Employee Holiday Calendar View ---
export const calendarsPublicRouter = Router();
calendarsPublicRouter.use(authenticate, resolveTenant);
calendarsPublicRouter.get('/holidays', async (req: Request, res: Response) => {
  const year = typeof req.query.year === 'string' ? Number(req.query.year) : undefined;
  const result = await calendarsService.getEmployeeVisibleHolidays(
    req.auth!,
    year && !Number.isNaN(year) ? year : undefined,
  );
  sendSuccess(res, result);
});

calendarsPublicRouter.get(
  '/personal',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ query: teamCalendarQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as Parameters<typeof calendarsService.getPersonalCalendar>[1];
    const result = await calendarsService.getPersonalCalendar(req.auth!, query);
    sendSuccess(res, result);
  },
);

calendarsPublicRouter.get(
  '/team',
  requirePermission(PERMISSIONS.LEAVE_READ),
  validateRequest({ query: teamCalendarQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as Parameters<typeof calendarsService.getTeamCalendar>[2];
    const result = await calendarsService.getTeamCalendar(req.auth!, req.requiredScope!, query);
    sendSuccess(res, result);
  },
);
