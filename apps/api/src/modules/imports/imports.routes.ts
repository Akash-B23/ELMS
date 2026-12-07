import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { PERMISSIONS } from '@elms/shared';
import type { z } from 'zod';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { getImportTemplateCsv, MAX_IMPORT_BYTES } from './imports.parser.js';
import {
  confirmImportBodySchema,
  exportEmployeesQuerySchema,
  importErrorsQuerySchema,
  importJobParamsSchema,
  importTemplateParamsSchema,
  listImportJobsQuerySchema,
  previewImportBodySchema,
} from './imports.schema.js';
import * as importsService from './imports.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMPORT_BYTES },
});

export const importsRouter = Router();
importsRouter.use(authenticate, resolveTenant);

importsRouter.get(
  '/',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  validateRequest({ query: listImportJobsQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof listImportJobsQuerySchema>;
    const { items, meta } = await importsService.listImportJobs(req.auth!, query);
    sendSuccess(res, items, 200, meta);
  },
);

importsRouter.get(
  '/templates/:importType',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  validateRequest({ params: importTemplateParamsSchema }),
  async (req: Request, res: Response) => {
    const tpl = getImportTemplateCsv(req.params.importType as never);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${tpl.fileName}"`);
    res.status(200).send(tpl.csv);
  },
);

importsRouter.get(
  '/export/employees',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  validateRequest({ query: exportEmployeesQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof exportEmployeesQuerySchema>;
    const out = await importsService.exportEmployeesData(req.auth!, query.format);
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${out.fileName}"`);
    res.status(200).send(out.body);
  },
);

importsRouter.post(
  '/preview',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  upload.single('file'),
  validateRequest({ body: previewImportBodySchema }),
  async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof previewImportBodySchema>;
    const result = await importsService.previewImportJob(
      req.auth!,
      {
        importType: body.importType,
        fileName: req.file?.originalname ?? body.fileName ?? 'import.csv',
        buffer: req.file?.buffer,
        csvText: body.csvContent,
      },
      {
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      },
    );
    sendSuccess(res, result, 201);
  },
);

importsRouter.post(
  '/confirm',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  validateRequest({ body: confirmImportBodySchema }),
  async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof confirmImportBodySchema>;
    const result = await importsService.confirmImportJob(req.auth!, body.jobId, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    sendSuccess(res, result);
  },
);

importsRouter.get(
  '/:jobId',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  validateRequest({ params: importJobParamsSchema }),
  async (req: Request, res: Response) => {
    const detail = await importsService.getImportJobDetail(req.auth!, String(req.params.jobId));
    sendSuccess(res, detail);
  },
);

importsRouter.get(
  '/:jobId/errors',
  requirePermission(PERMISSIONS.IMPORT_EXPORT_EXECUTE),
  validateRequest({ params: importJobParamsSchema, query: importErrorsQuerySchema }),
  async (req: Request, res: Response) => {
    const query = req.validatedQuery as z.infer<typeof importErrorsQuerySchema>;
    const result = await importsService.getImportJobErrors(
      req.auth!,
      String(req.params.jobId),
      query.format,
    );
    if ('csv' in result && result.csv !== undefined) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
      res.status(200).send(result.csv);
      return;
    }
    sendSuccess(res, result.errors);
  },
);
