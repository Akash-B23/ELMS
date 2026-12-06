import { z } from 'zod';
import { LEAVE_CATEGORIES, paginationQuerySchema } from '@elms/shared';

export const listLeaveTypesQuerySchema = paginationQuerySchema.extend({
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  category: z.enum(LEAVE_CATEGORIES).optional(),
});

export const createLeaveTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .toUpperCase()
    .regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  displayColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#4f46e5'),
  category: z.enum(LEAVE_CATEGORIES).default('LEAVE'),
  isPaid: z.boolean().default(true),
  isActive: z.boolean().default(true),
  allowHalfDay: z.boolean().default(true),
  allowHourly: z.boolean().default(false),
  allowNegativeBalance: z.boolean().default(false),
  allowBackdated: z.boolean().default(true),
  attachmentRequired: z.boolean().default(false),
  attachmentThresholdDays: z.number().int().min(1).max(365).nullable().optional(),
  eligibilityJson: z.record(z.unknown()).nullable().optional(),
  effectiveFrom: z.coerce.date().optional(),
  effectiveTo: z.coerce.date().nullable().optional(),
});

export const updateLeaveTypeSchema = createLeaveTypeSchema.omit({ code: true }).partial();

export const toggleLeaveTypeStatusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().max(400).optional(),
});
