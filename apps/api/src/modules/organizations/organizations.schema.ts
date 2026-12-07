import { z } from 'zod';

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  defaultTimezone: z.string().trim().min(2).max(64).optional(),
  multiOrgEnabled: z.boolean().optional(),
});

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(100).regex(/^[a-z0-9-]+$/),
  code: z.string().trim().min(2).max(40).toUpperCase(),
  defaultTimezone: z.string().trim().min(2).max(64).default('UTC'),
});

export const updateOrgSettingsSchema = z.object({
  selfRegistrationEnabled: z.boolean().optional(),
  allowEmployeeIdLogin: z.boolean().optional(),
  passwordMinLength: z.number().int().min(8).max(64).optional(),
  passwordRequireUpper: z.boolean().optional(),
  passwordRequireLower: z.boolean().optional(),
  passwordRequireNumber: z.boolean().optional(),
  passwordRequireSymbol: z.boolean().optional(),
  passwordHistoryCount: z.number().int().min(0).max(24).optional(),
  maxFailedLogins: z.number().int().min(3).max(20).optional(),
  lockoutDurationMinutes: z.number().int().min(1).max(1440).optional(),
  maxConcurrentSessions: z.number().int().min(1).max(20).optional(),
  leaveYearType: z.enum(['CALENDAR', 'FINANCIAL']).optional(),
  leaveYearStartMonth: z.number().int().min(1).max(12).optional(),
  pendingBalanceStrategy: z.enum(['RESERVE_ON_SUBMIT', 'DEDUCT_ON_APPROVAL']).optional(),
  dataRetentionDays: z.number().int().min(30).max(36500).optional(),
  smtpConfigJson: z
    .object({
      provider: z.enum(['SMTP', 'SES_SMTP']).default('SMTP'),
      host: z.string().trim().min(1).max(255),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean().default(false),
      user: z.string().trim().max(255).optional().default(''),
      pass: z.string().max(500).optional(),
      fromName: z.string().trim().min(1).max(160),
      fromEmail: z.string().email(),
    })
    .nullable()
    .optional(),
});

export const departmentBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(40).toUpperCase(),
  parentDepartmentId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const designationBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(40).toUpperCase(),
  level: z.number().int().min(1).max(20).default(1),
  isActive: z.boolean().optional(),
});

export const locationBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(40).toUpperCase(),
  country: z.string().trim().min(2).max(80),
  state: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  timezone: z.string().trim().min(2).max(64).default('UTC'),
  isActive: z.boolean().optional(),
});

export const employmentTypeBodySchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(1).max(40).toUpperCase(),
  isActive: z.boolean().optional(),
});
