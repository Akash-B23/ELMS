import { NotificationChannel } from '@prisma/client';
import { z } from 'zod';
import { NOTIFICATION_EVENTS, paginationQuerySchema } from '@elms/shared';

const eventKeyValues = Object.values(NOTIFICATION_EVENTS) as [string, ...string[]];

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  eventKey: z.enum(eventKeyValues).optional(),
});

export const updatePreferencesSchema = z.object({
  preferences: z
    .array(
      z.object({
        eventKey: z.enum(eventKeyValues),
        emailEnabled: z.boolean(),
        inAppEnabled: z.boolean(),
      }),
    )
    .min(1),
});

export const listEmailLogsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['QUEUED', 'SENT', 'FAILED']).optional(),
  eventKey: z.enum(eventKeyValues).optional(),
});

export const upsertTemplateParamsSchema = z.object({
  eventKey: z.enum(eventKeyValues),
});

export const upsertTemplateBodySchema = z.object({
  channel: z.nativeEnum(NotificationChannel),
  subjectTemplate: z.string().trim().min(2).max(255),
  bodyTemplate: z.string().trim().min(2).max(8000),
  isActive: z.boolean().default(true),
});
