import { EncashmentStatus, LeaveAdjustmentType, LedgerTxType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@elms/shared';

export const myBalancesQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const employeeBalanceParamsSchema = z.object({
  employeeId: z.string().uuid(),
});

export const listLedgerQuerySchema = paginationQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  leaveYear: z.coerce.number().int().min(2000).max(2100).optional(),
  txType: z.nativeEnum(LedgerTxType).optional(),
});

export const triggerAccrualJobSchema = z.object({
  asOfDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
    .optional(),
  periodOverride: z.string().trim().min(1).max(40).optional(),
});

export const listAdjustmentsQuerySchema = paginationQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  leaveYear: z.coerce.number().int().min(2000).max(2100).optional(),
  adjustmentType: z.nativeEnum(LeaveAdjustmentType).optional(),
});

export const createBalanceAdjustmentSchema = z
  .object({
    employeeId: z.string().uuid(),
    leaveTypeId: z.string().uuid(),
    leaveYear: z.coerce.number().int().min(2000).max(2100),
    adjustmentType: z.nativeEnum(LeaveAdjustmentType),
    amount: z.coerce.number().positive().max(365).optional(),
    reversedTransactionId: z.string().uuid().optional(),
    reason: z.string().trim().min(5, 'Mandatory reason must be at least 5 characters').max(500),
  })
  .superRefine((val, ctx) => {
    if (val.adjustmentType === LeaveAdjustmentType.REVERSAL) {
      if (!val.reversedTransactionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reversedTransactionId'],
          message: 'reversedTransactionId is required for REVERSAL adjustments',
        });
      }
    } else if (val.amount === undefined || val.amount <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount'],
        message: 'A positive amount is required for CREDIT or DEBIT adjustments',
      });
    }
  });

export const triggerYearEndJobSchema = z.object({
  fromLeaveYear: z.coerce.number().int().min(2000).max(2100),
  mode: z.enum(['PREVIEW', 'EXECUTE']).default('PREVIEW'),
});

export const triggerExpiryJobSchema = z.object({
  leaveYear: z.coerce.number().int().min(2000).max(2100),
  asOfDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
    .optional(),
  mode: z.enum(['PREVIEW', 'EXECUTE']).default('PREVIEW'),
});

export const listEncashmentsQuerySchema = paginationQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
  leaveYear: z.coerce.number().int().min(2000).max(2100).optional(),
  status: z.nativeEnum(EncashmentStatus).optional(),
});

export const createEncashmentSchema = z.object({
  employeeId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid(),
  leaveYear: z.coerce.number().int().min(2000).max(2100),
  daysRequested: z.coerce.number().positive().max(365),
  reason: z.string().trim().min(3).max(500),
});

export const encashmentParamsSchema = z.object({
  id: z.string().uuid(),
});

export const approveEncashmentSchema = z.object({
  daysApproved: z.coerce.number().positive().max(365).optional(),
  comment: z.string().trim().max(500).optional(),
});

export const rejectEncashmentSchema = z.object({
  comment: z.string().trim().min(3, 'Rejection reason is required').max(500),
});

export const exportEncashmentsQuerySchema = z.object({
  leaveYear: z.coerce.number().int().min(2000).max(2100).optional(),
  markExported: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  includeExported: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  payrollBatchRef: z.string().trim().min(2).max(100).optional(),
});
