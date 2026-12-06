import { LedgerTxType } from '@prisma/client';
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
