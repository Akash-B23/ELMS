import type { Request, Response } from 'express';
import type { z } from 'zod';
import { sendSuccess } from '../../utils/response.js';
import type {
  absenceTrendsQuerySchema,
  createExportBodySchema,
  departmentSummaryQuerySchema,
  encashmentReportQuerySchema,
  listExportsQuerySchema,
  pendingApprovalsReportQuerySchema,
  personalStatementQuerySchema,
  teamUtilizationQuerySchema,
  utilizationQuerySchema,
} from './reports.schema.js';
import * as reportsService from './reports.service.js';

export async function getPersonalStatementHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof personalStatementQuerySchema>;
  const data = await reportsService.getPersonalStatement(req.auth!, req.requiredScope!, query);
  sendSuccess(res, data);
}

export async function getUtilizationHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof utilizationQuerySchema>;
  const data = await reportsService.getUtilizationReport(req.auth!, req.requiredScope!, query);
  sendSuccess(res, { leaveYear: data.leaveYear, scope: data.scope, summary: data.summary, items: data.items }, 200, data.meta);
}

export async function getTeamUtilizationHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof teamUtilizationQuerySchema>;
  const data = await reportsService.getTeamUtilizationReport(req.auth!, req.requiredScope!, query);
  sendSuccess(res, data);
}

export async function getDepartmentSummaryHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof departmentSummaryQuerySchema>;
  const data = await reportsService.getDepartmentSummaryReport(req.auth!, req.requiredScope!, query);
  sendSuccess(res, data);
}

export async function getAbsenceTrendsHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof absenceTrendsQuerySchema>;
  const data = await reportsService.getAbsenceTrendsReport(req.auth!, req.requiredScope!, query);
  sendSuccess(res, data);
}

export async function getPendingApprovalsHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof pendingApprovalsReportQuerySchema>;
  const data = await reportsService.getPendingApprovalsReport(req.auth!, req.requiredScope!, query);
  sendSuccess(
    res,
    { scope: data.scope, summary: data.summary, byApprover: data.byApprover, items: data.items },
    200,
    data.meta,
  );
}

export async function getEncashmentHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof encashmentReportQuerySchema>;
  const data = await reportsService.getEncashmentReport(req.auth!, req.requiredScope!, query);
  sendSuccess(
    res,
    { leaveYear: data.leaveYear, scope: data.scope, summary: data.summary, byLeaveType: data.byLeaveType, items: data.items },
    200,
    data.meta,
  );
}

export async function createExportHandler(req: Request, res: Response) {
  const body = req.body as z.infer<typeof createExportBodySchema>;
  const result = await reportsService.createExportJob(req.auth!, req.requiredScope!, body, {
    ipAddress: req.ip,
    userAgent: req.header('user-agent'),
    requestId: req.requestId,
  });
  sendSuccess(res, result, result.job.status === 'PENDING' ? 202 : 201);
}

export async function listExportsHandler(req: Request, res: Response) {
  const query = req.validatedQuery as z.infer<typeof listExportsQuerySchema>;
  const { items, meta } = await reportsService.listExportJobs(req.auth!, req.requiredScope!, query);
  sendSuccess(res, items, 200, meta);
}

export async function getExportDetailHandler(req: Request, res: Response) {
  const job = await reportsService.getExportJobDetail(
    req.auth!,
    req.requiredScope!,
    String(req.params.jobId),
  );
  sendSuccess(res, job);
}

export async function downloadExportHandler(req: Request, res: Response) {
  const delivery = req.query.delivery === 'signed-url' ? 'signed-url' : 'stream';
  const file = await reportsService.downloadExportJobFile(
    req.auth!,
    req.requiredScope!,
    String(req.params.jobId),
    delivery,
  );
  if (file.mode === 'signed-url') {
    res.setHeader('Cache-Control', 'private, no-store');
    sendSuccess(res, {
      signedUrl: file.signedUrl,
      expiresInSeconds: file.expiresInSeconds,
      fileName: file.fileName,
      mimeType: file.mimeType,
    });
    return;
  }
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(file.buffer);
}
