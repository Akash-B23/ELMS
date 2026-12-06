import { z } from 'zod';
import {
  ACCRUAL_FREQUENCIES,
  CONSUMPTION_PRIORITIES,
  PRORATION_METHODS,
  ROUNDING_MODES,
  SANDWICH_MODES,
} from '@elms/shared';

export const policyLeaveTypeConfigSchema = z.object({
  leaveTypeId: z.string().uuid(),
  annualEntitlement: z.number().min(0).max(366),
  minDuration: z.number().min(0.1).max(30).default(0.5),
  maxDuration: z.number().min(0.5).max(366).nullable().optional(),
  maxConsecutiveDays: z.number().int().min(1).max(366).nullable().optional(),
  advanceNoticeDays: z.number().int().min(0).max(365).default(0),
  bookingHorizonDays: z.number().int().min(1).max(730).nullable().optional(),
  probationEligible: z.boolean().default(true),
  maxNegativeBalance: z.number().min(0).max(60).default(0),
  backdateLimitDays: z.number().int().min(0).max(365).nullable().optional(),
  sandwichRule: z
    .object({
      mode: z.enum(SANDWICH_MODES).default('DISABLED'),
      adjacentThresholdDays: z.number().int().min(1).max(30).optional(),
    })
    .default({ mode: 'DISABLED' }),
  approvalWorkflowId: z.string().uuid().nullable().optional(),
  accrualRule: z
    .object({
      frequency: z.enum(ACCRUAL_FREQUENCIES).default('MONTHLY'),
      accrualDay: z.number().int().min(1).max(31).nullable().optional(),
      prorationMethod: z.enum(PRORATION_METHODS).default('DAILY_PRO_RATA'),
      joiningCutoffDay: z.number().int().min(1).max(31).nullable().optional(),
      roundingMode: z.enum(ROUNDING_MODES).default('NEAREST_HALF'),
    })
    .default({
      frequency: 'MONTHLY',
      prorationMethod: 'DAILY_PRO_RATA',
      roundingMode: 'NEAREST_HALF',
    }),
  carryForwardRule: z
    .object({
      enabled: z.boolean().default(false),
      maxCarryForwardDays: z.number().min(0).max(365).default(0),
      expiryMonths: z.number().int().min(1).max(24).nullable().optional(),
      expiryDateRule: z.string().trim().max(40).nullable().optional(),
      consumptionPriority: z.enum(CONSUMPTION_PRIORITIES).default('CARRY_FORWARD_FIRST'),
    })
    .default({
      enabled: false,
      maxCarryForwardDays: 0,
      consumptionPriority: 'CARRY_FORWARD_FIRST',
    }),
  encashmentRule: z
    .object({
      enabled: z.boolean().default(false),
      minBalanceToRetain: z.number().min(0).max(365).default(0),
      maxEncashmentDays: z.number().min(0).max(365).default(0),
      requiresHrApproval: z.boolean().default(true),
    })
    .default({
      enabled: false,
      minBalanceToRetain: 0,
      maxEncashmentDays: 0,
      requiresHrApproval: true,
    }),
  entitlements: z
    .array(
      z.object({
        employmentTypeId: z.string().uuid().nullable().optional(),
        tenureMinMonths: z.number().int().min(0).max(600).nullable().optional(),
        tenureMaxMonths: z.number().int().min(0).max(600).nullable().optional(),
        entitlementDays: z.number().min(0).max(366),
      }),
    )
    .optional(),
});

export const policyVersionInputSchema = z.object({
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().nullable().optional(),
  leaveYearType: z.enum(['CALENDAR', 'FINANCIAL']).default('CALENDAR'),
  leaveYearStartMonth: z.number().int().min(1).max(12).default(1),
  pendingStrategy: z.enum(['RESERVE_ON_SUBMIT', 'DEDUCT_ON_APPROVAL']).default('RESERVE_ON_SUBMIT'),
  eligibilityRulesJson: z.record(z.unknown()).nullable().optional(),
  cloneFromVersionId: z.string().uuid().optional(),
  leaveTypes: z.array(policyLeaveTypeConfigSchema).default([]),
});

export const createPolicySchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .toUpperCase()
    .regex(/^[A-Z0-9_-]+$/),
  description: z.string().trim().max(400).nullable().optional(),
  initialVersion: policyVersionInputSchema.optional(),
  activateImmediately: z.boolean().default(false),
});

export const updatePolicySchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const assignPolicySchema = z.object({
  effectiveFrom: z.coerce.date(),
  employeeIds: z.array(z.string().uuid()).optional(),
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  employmentTypeId: z.string().uuid().optional(),
});

export const policyVersionParamsSchema = z.object({
  id: z.string().uuid(),
  versionId: z.string().uuid(),
});
