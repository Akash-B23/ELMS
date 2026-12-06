import { ApprovalMode, ApproverType } from '@prisma/client';
import { z } from 'zod';

const stepConditionSchema = z
  .object({
    leaveTypeIds: z.array(z.string().uuid()).optional(),
    departmentIds: z.array(z.string().uuid()).optional(),
    locationIds: z.array(z.string().uuid()).optional(),
    minDurationDays: z.number().min(0).max(366).nullable().optional(),
    maxDurationDays: z.number().min(0).max(366).nullable().optional(),
  })
  .nullable()
  .optional();

export const workflowStepInputSchema = z.object({
  stepOrder: z.number().int().min(1).max(20),
  mode: z.nativeEnum(ApprovalMode).default(ApprovalMode.SEQUENTIAL),
  approverType: z.nativeEnum(ApproverType),
  approverRefId: z.string().uuid().nullable().optional(),
  conditionJson: stepConditionSchema,
  slaHours: z.number().int().min(1).max(720).nullable().optional(),
  escalationTargetType: z.nativeEnum(ApproverType).nullable().optional(),
  escalationTargetId: z.string().uuid().nullable().optional(),
  allowAutoApproveOnTimeout: z.boolean().default(false),
});

const routingRulesSchema = z
  .object({
    leaveTypeIds: z.array(z.string().uuid()).optional(),
    departmentIds: z.array(z.string().uuid()).optional(),
    locationIds: z.array(z.string().uuid()).optional(),
    minDays: z.number().min(0).max(366).nullable().optional(),
    maxDays: z.number().min(0).max(366).nullable().optional(),
    priority: z.number().int().min(0).max(1000).optional(),
  })
  .default({});

export const createWorkflowSchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .toUpperCase()
    .regex(/^[A-Z0-9_-]+$/),
  description: z.string().trim().max(400).nullable().optional(),
  routingRulesJson: routingRulesSchema,
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  steps: z.array(workflowStepInputSchema).min(1, 'At least one approval step is required'),
});

export const updateWorkflowSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  routingRulesJson: routingRulesSchema.optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
  steps: z.array(workflowStepInputSchema).min(1).optional(),
});

export const toggleWorkflowStatusSchema = z.object({
  isActive: z.boolean(),
});
