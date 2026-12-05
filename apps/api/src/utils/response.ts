import type { Response } from 'express';
import type { ApiSuccessResponse, PaginationMeta } from '@elms/shared';

export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: PaginationMeta,
): Response<ApiSuccessResponse<T>> {
  const payload: ApiSuccessResponse<T> = { success: true, data };
  if (meta) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}
