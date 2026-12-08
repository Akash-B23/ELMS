import { z } from 'zod';
import {
  ENCASHMENT_STATUSES,
  EXPORT_FORMATS,
  EXPORT_REPORT_TYPES,
  LEAVE_APPLICATION_STATUSES,
} from '@elms/shared';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const reportBaseQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  fromDate: z
    .string()
    .regex(isoDateRegex, 'fromDate must be YYYY-MM-DD')
    .optional(),
  toDate: z
    .string()
    .regex(isoDateRegex, 'toDate must be YYYY-MM-DD')
    .optional(),
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
});

export const utilizationQuerySchema = reportBaseQuerySchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z
    .enum(['employeeName', 'employeeId', 'leaveTypeName', 'consumed', 'availableBalance', 'utilizationPct'])
    .default('employeeName'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

export const personalStatementQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  employeeId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
});

export const teamUtilizationQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  fromDate: z.string().regex(isoDateRegex, 'fromDate must be YYYY-MM-DD').optional(),
  toDate: z.string().regex(isoDateRegex, 'toDate must be YYYY-MM-DD').optional(),
  leaveTypeId: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
});

export const departmentSummaryQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  locationId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
});

export const absenceTrendsQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
});

export const pendingApprovalsReportQuerySchema = z.object({
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  overdueOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  status: z.enum(LEAVE_APPLICATION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['submittedAt', 'dueAt', 'workingDays', 'employeeName']).default('submittedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

export const encashmentReportQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  status: z.enum(ENCASHMENT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createExportBodySchema = z.object({
  reportType: z.enum(EXPORT_REPORT_TYPES),
  format: z.enum(EXPORT_FORMATS),
  async: z.boolean().optional().default(false),
  filters: z
    .object({
      year: z.coerce.number().int().min(2000).max(2100).optional(),
      fromDate: z.string().regex(isoDateRegex).optional(),
      toDate: z.string().regex(isoDateRegex).optional(),
      departmentId: z.string().uuid().optional(),
      locationId: z.string().uuid().optional(),
      leaveTypeId: z.string().uuid().optional(),
      employeeId: z.string().uuid().optional(),
      search: z.string().trim().max(200).optional(),
      overdueOnly: z.boolean().optional(),
      status: z.string().trim().max(64).optional(),
    })
    .optional()
    .default({}),
});

export const listExportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  reportType: z.enum(EXPORT_REPORT_TYPES).optional(),
  format: z.enum(EXPORT_FORMATS).optional(),
});

export const exportJobParamsSchema = z.object({
  jobId: z.string().uuid(),
});
