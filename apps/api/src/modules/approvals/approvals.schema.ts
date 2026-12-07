import { z } from 'zod';
import { paginationQuerySchema } from '@elms/shared';

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const assignmentIdParamSchema = z.object({
  assignmentId: z.string().uuid(),
});

export const modificationRequestParamSchema = z.object({
  requestId: z.string().uuid(),
});

export const listApprovalsQuerySchema = paginationQuerySchema.extend({
  leaveTypeId: z.string().uuid().optional(),
  includeAll: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const approveDecisionSchema = z.object({
  comment: z.string().trim().max(1000).optional(),
});

export const rejectDecisionSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason (min 3 characters) is required').max(1000),
});

export const requestInfoSchema = z.object({
  comment: z.string().trim().min(3, 'Comment (min 3 characters) is required').max(1000),
});

export const reassignApprovalSchema = z.object({
  newApproverUserId: z.string().uuid(),
  reason: z.string().trim().min(3, 'Reassignment reason is required').max(500),
});

export const createDelegationSchema = z.object({
  delegatorId: z.string().uuid().optional(),
  delegateId: z.string().uuid(),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  leaveTypeIds: z.array(z.string().uuid()).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const updateDelegationSchema = z.object({
  startDate: isoDateSchema.optional(),
  endDate: isoDateSchema.optional(),
  leaveTypeIds: z.array(z.string().uuid()).optional(),
  reason: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});
