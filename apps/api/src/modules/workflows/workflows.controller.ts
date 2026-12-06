import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import * as workflowsService from './workflows.service.js';

export async function listWorkflowsController(req: Request, res: Response, next: NextFunction) {
  try {
    const items = await workflowsService.listWorkflows(req.auth!.organizationId);
    sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
}

export async function getWorkflowDetailController(req: Request, res: Response, next: NextFunction) {
  try {
    const item = await workflowsService.getWorkflowDetail(req.auth!.organizationId, String(req.params.id));
    sendSuccess(res, item);
  } catch (err) {
    next(err);
  }
}

export async function createWorkflowController(req: Request, res: Response, next: NextFunction) {
  try {
    const created = await workflowsService.createWorkflow(req.auth!, req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateWorkflowController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await workflowsService.updateWorkflow(
      req.auth!,
      String(req.params.id),
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function toggleWorkflowStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const updated = await workflowsService.toggleWorkflowStatus(
      req.auth!,
      String(req.params.id),
      req.body.isActive,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}
