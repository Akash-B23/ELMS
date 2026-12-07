import { ImportJobStatus, ImportType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@elms/shared';

export const listImportJobsQuerySchema = paginationQuerySchema.extend({
  importType: z.nativeEnum(ImportType).optional(),
  status: z.nativeEnum(ImportJobStatus).optional(),
});

export const previewImportBodySchema = z.object({
  importType: z.nativeEnum(ImportType),
  fileName: z.string().trim().min(1).max(255).optional(),
  csvContent: z.string().min(1).optional(),
});

export const confirmImportBodySchema = z.object({
  jobId: z.string().uuid(),
});

export const importJobParamsSchema = z.object({
  jobId: z.string().uuid(),
});

export const importTemplateParamsSchema = z.object({
  importType: z.nativeEnum(ImportType),
});

export const importErrorsQuerySchema = z.object({
  format: z.enum(['json', 'csv']).default('json'),
});

export const exportEmployeesQuerySchema = z.object({
  format: z.enum(['csv', 'xlsx']).default('csv'),
});
