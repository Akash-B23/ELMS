import { z } from 'zod';
import {
  EMPLOYMENT_STATUSES,
  OFFBOARD_TERMINATION_TYPES,
  paginationQuerySchema,
} from '@elms/shared';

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
  initializeBalances: z.boolean().default(true),
  sendInvite: z.boolean().default(true),
});

export const updateEmployeeSchema = createEmployeeSchema
  .omit({ employeeId: true, officialEmail: true, roleIds: true, initializeBalances: true, sendInvite: true })
  .partial()
  .extend({
    reason: z.string().trim().max(500).optional(),
    effectiveDate: z.coerce.date().optional(),
  });

export const transferEmployeeSchema = z.object({
  effectiveDate: z.coerce.date(),
  departmentId: z.string().uuid().optional(),
  designationId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  employmentTypeId: z.string().uuid().optional(),
  workScheduleId: z.string().uuid().nullable().optional(),
  holidayCalendarId: z.string().uuid().nullable().optional(),
  leavePolicyId: z.string().uuid().nullable().optional(),
  reportingManagerId: z.string().uuid().nullable().optional(),
  secondaryManagerId: z.string().uuid().nullable().optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  reason: z.string().trim().min(3, 'Transfer reason is required').max(500),
});

export const offboardPreviewQuerySchema = z.object({
  lastWorkingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
});

export const offboardEmployeeSchema = z.object({
  lastWorkingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
  terminationType: z.enum(OFFBOARD_TERMINATION_TYPES).default('RESIGNED'),
  futureLeaveAction: z.enum(['CANCEL_ALL', 'REVIEW_ONLY']).default('CANCEL_ALL'),
  reassignApprovalsToUserId: z.string().uuid().nullable().optional(),
  newManagerForDirectReportsId: z.string().uuid().nullable().optional(),
  deactivateAuthImmediately: z.boolean().default(false),
  createSettlementEncashment: z.boolean().default(false),
  reason: z.string().trim().min(3, 'Offboarding reason is required').max(500),
});

export const rehireEmployeeSchema = z.object({
  rehireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
  newEmployeeId: z.string().trim().min(2).max(64).optional(),
  employmentStatus: z.enum(['ACTIVE', 'PROBATION']).default('ACTIVE'),
  probationEndDate: z.coerce.date().nullable().optional(),
  employmentTypeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  designationId: z.string().uuid(),
  locationId: z.string().uuid(),
  workScheduleId: z.string().uuid().nullable().optional(),
  holidayCalendarId: z.string().uuid().nullable().optional(),
  leavePolicyId: z.string().uuid().nullable().optional(),
  reportingManagerId: z.string().uuid().nullable().optional(),
  secondaryManagerId: z.string().uuid().nullable().optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  initializeBalances: z.boolean().default(true),
  sendInvite: z.boolean().default(true),
  reason: z.string().trim().min(3, 'Rehire reason is required').max(500),
});

export const runDeactivationJobSchema = z.object({
  asOfTime: z.coerce.date().optional(),
});
