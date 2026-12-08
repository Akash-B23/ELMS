import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ERROR_CODES } from '@elms/shared';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import {
  addLeaveComment,
  calculatePreview,
  cancelLeave,
  createLeaveApplication,
  downloadLeaveAttachment,
  getLeaveDetail,
  getLeaveHistory,
  listLeaves,
  requestLeaveModification,
  submitDraftLeave,
  updateDraftLeave,
  uploadLeaveAttachment,
  withdrawLeave,
} from './leaves.service.js';

function getOptionalIdempotencyKey(req: Request): string {
  const raw = req.header('idempotency-key')?.trim();
  if (raw && raw.length >= 8 && raw.length <= 180) {
    return raw;
  }
  return randomUUID();
}

function getIdempotencyKey(req: Request): string {
  const key = req.header('idempotency-key')?.trim();
  if (!key || key.length < 8 || key.length > 180) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Idempotency-Key header (8–180 chars) is required for leave submission',
    );
  }
  return key;
}

export async function calculatePreviewController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const result = await calculatePreview(req.auth!, req.body);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function createLeaveController(req: Request, res: Response, next: NextFunction) {
  try {
    const idempotencyKey = getIdempotencyKey(req);
    const { application, replayed } = await createLeaveApplication(
      req.auth!,
      req.body,
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, application, replayed ? 200 : 201);
  } catch (err) {
    next(err);
  }
}

export async function updateDraftLeaveController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const updated = await updateDraftLeave(req.auth!, String(req.params.id), req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function submitDraftLeaveController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const idempotencyKey = getIdempotencyKey(req);
    const { application } = await submitDraftLeave(req.auth!, String(req.params.id), idempotencyKey, {
      requestId: req.requestId,
    });
    sendSuccess(res, application);
  } catch (err) {
    next(err);
  }
}

export async function listLeavesController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = req.validatedQuery as Parameters<typeof listLeaves>[2];
    const { items, meta } = await listLeaves(req.auth!, req.requiredScope!, query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getLeaveDetailController(req: Request, res: Response, next: NextFunction) {
  try {
    const detail = await getLeaveDetail(req.auth!, req.requiredScope!, String(req.params.id));
    sendSuccess(res, detail);
  } catch (err) {
    next(err);
  }
}

export async function getLeaveHistoryController(req: Request, res: Response, next: NextFunction) {
  try {
    const history = await getLeaveHistory(req.auth!, req.requiredScope!, String(req.params.id));
    sendSuccess(res, history);
  } catch (err) {
    next(err);
  }
}

export async function addLeaveCommentController(req: Request, res: Response, next: NextFunction) {
  try {
    const comment = await addLeaveComment(
      req.auth!,
      req.requiredScope!,
      String(req.params.id),
      req.body,
    );
    sendSuccess(res, comment, 201);
  } catch (err) {
    next(err);
  }
}

export async function uploadLeaveAttachmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const attachment = await uploadLeaveAttachment(req.auth!, String(req.params.id), req.file, {
      requestId: req.requestId,
    });
    sendSuccess(res, attachment, 201);
  } catch (err) {
    next(err);
  }
}

export async function downloadLeaveAttachmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const delivery = req.query.delivery === 'signed-url' ? 'signed-url' : 'stream';
    const result = await downloadLeaveAttachment(
      req.auth!,
      req.requiredScope!,
      String(req.params.id),
      String(req.params.attachmentId),
      delivery,
    );
    if (result.mode === 'signed-url') {
      res.setHeader('Cache-Control', 'private, no-store');
      sendSuccess(res, {
        signedUrl: result.signedUrl,
        expiresInSeconds: result.expiresInSeconds,
        fileName: result.fileName,
        mimeType: result.mimeType,
      });
      return;
    }
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(result.buffer);
  } catch (err) {
    next(err);
  }
}

export async function withdrawLeaveController(req: Request, res: Response, next: NextFunction) {
  try {
    const idempotencyKey = getOptionalIdempotencyKey(req);
    const updated = await withdrawLeave(
      req.auth!,
      String(req.params.id),
      req.body ?? {},
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function cancelLeaveController(req: Request, res: Response, next: NextFunction) {
  try {
    const idempotencyKey = getOptionalIdempotencyKey(req);
    const updated = await cancelLeave(
      req.auth!,
      String(req.params.id),
      req.body,
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function modifyLeaveController(req: Request, res: Response, next: NextFunction) {
  try {
    const modReq = await requestLeaveModification(req.auth!, String(req.params.id), req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, modReq, 201);
  } catch (err) {
    next(err);
  }
}
