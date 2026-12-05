import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../config/logger.js';

export function assignRequestId(req: Request, res: Response, next: NextFunction): void {
  const existing = req.header('x-request-id');
  const requestId = existing && existing.length <= 64 ? existing : `req_${crypto.randomUUID()}`;
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
}

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as Request).requestId ?? 'unknown',
  customProps: (req) => {
    const expressReq = req as Request;
    return {
      requestId: expressReq.requestId,
      organizationId: expressReq.auth?.organizationId,
      userId: expressReq.auth?.userId,
    };
  },
});
