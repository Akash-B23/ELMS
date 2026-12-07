import type { NextFunction, Request, Response } from 'express';
import type { NotificationEventKey } from '@elms/shared';
import { sendSuccess } from '../../utils/response.js';
import * as notificationsService from './notifications.service.js';

export async function listNotificationsController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = req.validatedQuery as Parameters<typeof notificationsService.listMyNotifications>[1];
    const result = await notificationsService.listMyNotifications(req.auth!, query);
    sendSuccess(res, { items: result.items, unreadCount: result.unreadCount }, 200, result.meta);
  } catch (err) {
    next(err);
  }
}

export async function getUnreadCountController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await notificationsService.getUnreadNotificationCount(req.auth!);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function markNotificationReadController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await notificationsService.markNotificationRead(req.auth!, String(req.params.id));
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function markAllNotificationsReadController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await notificationsService.markAllNotificationsRead(req.auth!);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getPreferencesController(req: Request, res: Response, next: NextFunction) {
  try {
    const prefs = await notificationsService.getMyNotificationPreferences(req.auth!);
    sendSuccess(res, prefs);
  } catch (err) {
    next(err);
  }
}

export async function updatePreferencesController(req: Request, res: Response, next: NextFunction) {
  try {
    const prefs = await notificationsService.updateMyNotificationPreferences(req.auth!, req.body, {
      requestId: req.requestId,
    });
    sendSuccess(res, prefs);
  } catch (err) {
    next(err);
  }
}

export async function listTemplatesController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await notificationsService.listOrgNotificationTemplates(req.auth!.organizationId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function upsertTemplateController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await notificationsService.upsertOrgNotificationTemplate(
      req.auth!,
      String(req.params.eventKey) as NotificationEventKey,
      req.body,
      { requestId: req.requestId },
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function listEmailLogsController(req: Request, res: Response, next: NextFunction) {
  try {
    const query = req.validatedQuery as Parameters<typeof notificationsService.listOrgEmailLogs>[1];
    const { items, meta } = await notificationsService.listOrgEmailLogs(req.auth!.organizationId, query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}
