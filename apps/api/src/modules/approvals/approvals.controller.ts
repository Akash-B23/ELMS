import type { NextFunction, Request, Response } from 'express';
import { ERROR_CODES } from '@elms/shared';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import * as approvalsService from './approvals.service.js';
import {
  approveModificationRequest,
  listPendingModificationRequests,
  rejectModificationRequest,
} from '../leaves/leaves.service.js';

function getIdempotencyKey(req: Request): string {
  const key = req.header('idempotency-key')?.trim();
  if (!key || key.length < 8 || key.length > 180) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Idempotency-Key header (8–180 chars) is required for approval actions',
    );
  }
  return key;
}

export async function listPendingApprovalsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const query = req.validatedQuery as Parameters<typeof approvalsService.listPendingApprovals>[2];
    const { items, meta } = await approvalsService.listPendingApprovals(
      req.auth!,
      req.requiredScope!,
      query,
    );
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function listApprovalHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const query = req.validatedQuery as Parameters<typeof approvalsService.listApprovalHistory>[2];
    const { items, meta } = await approvalsService.listApprovalHistory(
      req.auth!,
      req.requiredScope!,
      query,
    );
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function approveAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const idempotencyKey = getIdempotencyKey(req);
    const result = await approvalsService.decideApproval(
      req.auth!,
      String(req.params.assignmentId),
      'APPROVE',
      req.body?.comment,
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function rejectAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const idempotencyKey = getIdempotencyKey(req);
    const result = await approvalsService.decideApproval(
      req.auth!,
      String(req.params.assignmentId),
      'REJECT',
      req.body.reason,
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function requestInfoAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const idempotencyKey = getIdempotencyKey(req);
    const result = await approvalsService.decideApproval(
      req.auth!,
      String(req.params.assignmentId),
      'REQUEST_INFO',
      req.body.comment,
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function reassignAssignmentController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const result = await approvalsService.reassignApproval(
      req.auth!,
      String(req.params.assignmentId),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function triggerSlaEscalationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const result = await approvalsService.triggerSlaEscalationJob(req.auth!);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function listApproverDirectoryController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const users = await approvalsService.listApproverDirectory(req.auth!.organizationId);
    sendSuccess(res, users);
  } catch (err) {
    next(err);
  }
}

export async function getTeamOverviewController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const overview = await approvalsService.getTeamOverview(req.auth!, req.requiredScope!);
    sendSuccess(res, overview);
  } catch (err) {
    next(err);
  }
}

export async function listDelegationsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const items = await approvalsService.listDelegations(req.auth!, req.requiredScope!);
    sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
}

export async function createDelegationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const created = await approvalsService.createDelegation(
      req.auth!,
      req.requiredScope!,
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateDelegationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const updated = await approvalsService.updateDelegation(
      req.auth!,
      req.requiredScope!,
      String(req.params.id),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function revokeDelegationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const updated = await approvalsService.revokeDelegation(
      req.auth!,
      req.requiredScope!,
      String(req.params.id),
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function listPendingModificationsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const items = await listPendingModificationRequests(req.auth!, req.requiredScope!);
    sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
}

export async function approveModificationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const idempotencyKey = getIdempotencyKey(req);
    const updated = await approveModificationRequest(
      req.auth!,
      req.requiredScope!,
      String(req.params.requestId),
      req.body?.comment,
      idempotencyKey,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function rejectModificationController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const updated = await rejectModificationRequest(
      req.auth!,
      req.requiredScope!,
      String(req.params.requestId),
      req.body.reason,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}
