import { z } from 'zod';
import { EMPLOYMENT_STATUSES, paginationQuerySchema } from '@elms/shared';

export const listEmployeesQuerySchema = paginationQuerySchema.extend({
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  employmentTypeId: z.string().uuid().optional(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional(),
  managerId: z.string().uuid().optional(),
});

export const createEmployeeSchema = z.object({
  employeeId: z.string().trim().min(2).max(64),
  legalName: z.string().trim().min(2).max(160),
  preferredName: z.string().trim().max(160).optional(),
  officialEmail: z.string().trim().email().toLowerCase(),
  personalEmail: z.string().trim().email().toLowerCase().optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional(),
  joiningDate: z.coerce.date(),
  probationEndDate: z.coerce.date().nullable().optional(),
  confirmationDate: z.coerce.date().nullable().optional(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).default('ACTIVE'),
  employmentTypeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  designationId: z.string().uuid(),
  locationId: z.string().uuid(),
  country: z.string().trim().min(2).max(80),
  timezone: z.string().trim().min(2).max(64).default('UTC'),
  workScheduleId: z.string().uuid().nullable().optional(),
  holidayCalendarId: z.string().uuid().nullable().optional(),
  leavePolicyId: z.string().uuid().nullable().optional(),
  reportingManagerId: z.string().uuid().nullable().optional(),
  secondaryManagerId: z.string().uuid().nullable().optional(),
  roleIds: z.array(z.string().uuid()).optional(),
});

export const updateEmployeeSchema = createEmployeeSchema
  .omit({ employeeId: true, officialEmail: true, roleIds: true })
  .partial()
  .extend({
    reason: z.string().trim().max(500).optional(),
    effectiveDate: z.coerce.date().optional(),
  });
