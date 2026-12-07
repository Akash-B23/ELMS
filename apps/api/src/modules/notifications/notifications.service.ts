import { Prisma } from '@prisma/client';
import {
  NOTIFICATION_EVENT_CATALOG,
  type NotificationEventKey,
} from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  isMandatoryEvent,
} from '../../engines/notification-engine/index.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';
import type {
  listEmailLogsQuerySchema,
  listNotificationsQuerySchema,
  updatePreferencesSchema,
  upsertTemplateBodySchema,
} from './notifications.schema.js';

export async function listMyNotifications(
  auth: AuthContext,
  query: z.infer<typeof listNotificationsQuerySchema>,
) {
  const where: Prisma.NotificationWhereInput = {
    organizationId: auth.organizationId,
    userId: auth.userId,
    ...(query.unreadOnly ? { isRead: false } : {}),
    ...(query.eventKey ? { eventKey: query.eventKey } : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({
      where: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        isRead: false,
      },
    }),
  ]);

  return {
    items,
    unreadCount,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function getUnreadNotificationCount(auth: AuthContext) {
  const unreadCount = await prisma.notification.count({
    where: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      isRead: false,
    },
  });
  return { unreadCount };
}

export async function markNotificationRead(auth: AuthContext, notificationId: string) {
  const existing = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      organizationId: auth.organizationId,
      userId: auth.userId,
    },
  });
  if (!existing) {
    throw new NotFoundError('Notification not found');
  }

  if (existing.isRead) return existing;

  return prisma.notification.update({
    where: { id: existing.id },
    data: { isRead: true, readAt: new Date() },
  });
}

export async function markAllNotificationsRead(auth: AuthContext) {
  const result = await prisma.notification.updateMany({
    where: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
  return { markedCount: result.count };
}

export async function getMyNotificationPreferences(auth: AuthContext) {
  const saved = await prisma.notificationPreference.findMany({
    where: {
      organizationId: auth.organizationId,
      userId: auth.userId,
    },
  });
  const savedMap = new Map(saved.map((p) => [p.eventKey, p]));

  return NOTIFICATION_EVENT_CATALOG.map((item) => {
    const row = savedMap.get(item.eventKey);
    const locked = item.isMandatory || isMandatoryEvent(item.eventKey);
    return {
      eventKey: item.eventKey,
      label: item.label,
      description: item.description,
      isMandatory: locked,
      emailEnabled: locked ? true : (row?.emailEnabled ?? true),
      inAppEnabled: locked ? true : (row?.inAppEnabled ?? true),
    };
  });
}

export async function updateMyNotificationPreferences(
  auth: AuthContext,
  input: z.infer<typeof updatePreferencesSchema>,
  meta: { requestId?: string },
) {
  for (const item of input.preferences) {
    if (isMandatoryEvent(item.eventKey) && (!item.emailEnabled || !item.inAppEnabled)) {
      throw new BusinessRuleError(
        `Notification event '${item.eventKey}' is mandatory and cannot be disabled.`,
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const item of input.preferences) {
      const mandatory = isMandatoryEvent(item.eventKey);
      await tx.notificationPreference.upsert({
        where: {
          organizationId_userId_eventKey: {
            organizationId: auth.organizationId,
            userId: auth.userId,
            eventKey: item.eventKey,
          },
        },
        update: {
          emailEnabled: mandatory ? true : item.emailEnabled,
          inAppEnabled: mandatory ? true : item.inAppEnabled,
        },
        create: {
          organizationId: auth.organizationId,
          userId: auth.userId,
          eventKey: item.eventKey,
          emailEnabled: mandatory ? true : item.emailEnabled,
          inAppEnabled: mandatory ? true : item.inAppEnabled,
        },
      });
    }

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'NOTIFICATION_PREFERENCES_UPDATED',
      entityType: 'notification_preferences',
      entityId: auth.userId,
      newValues: input.preferences,
      requestId: meta.requestId,
    });
  });

  return getMyNotificationPreferences(auth);
}

export async function listOrgNotificationTemplates(organizationId: string) {
  const custom = await prisma.notificationTemplate.findMany({
    where: { organizationId },
    orderBy: [{ eventKey: 'asc' }, { channel: 'asc' }],
  });

  return {
    defaults: Object.values(DEFAULT_NOTIFICATION_TEMPLATES),
    overrides: custom,
  };
}

export async function upsertOrgNotificationTemplate(
  auth: AuthContext,
  eventKey: NotificationEventKey,
  input: z.infer<typeof upsertTemplateBodySchema>,
  meta: { requestId?: string },
) {
  const mandatory = isMandatoryEvent(eventKey);
  return prisma.$transaction(async (tx) => {
    const template = await tx.notificationTemplate.upsert({
      where: {
        organizationId_eventKey_channel: {
          organizationId: auth.organizationId,
          eventKey,
          channel: input.channel,
        },
      },
      update: {
        subjectTemplate: input.subjectTemplate,
        bodyTemplate: input.bodyTemplate,
        isMandatory: mandatory,
        isActive: mandatory ? true : input.isActive,
      },
      create: {
        organizationId: auth.organizationId,
        eventKey,
        channel: input.channel,
        subjectTemplate: input.subjectTemplate,
        bodyTemplate: input.bodyTemplate,
        isMandatory: mandatory,
        isActive: mandatory ? true : input.isActive,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'NOTIFICATION_TEMPLATE_UPDATED',
      entityType: 'notification_template',
      entityId: template.id,
      newValues: { eventKey, channel: input.channel, isActive: template.isActive },
      requestId: meta.requestId,
    });

    return template;
  });
}

export async function listOrgEmailLogs(
  organizationId: string,
  query: z.infer<typeof listEmailLogsQuerySchema>,
) {
  const where: Prisma.EmailLogWhereInput = {
    organizationId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.eventKey ? { eventKey: query.eventKey } : {}),
    ...(query.search
      ? {
          OR: [
            { recipientEmail: { contains: query.search, mode: 'insensitive' } },
            { subject: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    prisma.emailLog.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        recipientEmail: true,
        eventKey: true,
        dedupeKey: true,
        subject: true,
        status: true,
        attempts: true,
        providerMessageId: true,
        lastError: true,
        sentAt: true,
        createdAt: true,
      },
    }),
    prisma.emailLog.count({ where }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}
