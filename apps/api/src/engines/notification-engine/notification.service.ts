import { EmailDeliveryStatus, NotificationChannel, Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { decryptSecret } from '../../utils/crypto.js';
import { enqueueEmailJob } from './email.worker.js';
import { sendMailMessage } from './mailer.js';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  isMandatoryEvent,
  renderEmailHtml,
  renderTemplateText,
} from './templates.js';
import type { DispatchNotificationInput, OrgSmtpConfig } from './types.js';

export function parseOrgSmtpConfig(rawJson: unknown): OrgSmtpConfig | null {
  if (!rawJson || typeof rawJson !== 'object') return null;
  const obj = rawJson as Record<string, unknown>;
  let pass = typeof obj.pass === 'string' ? obj.pass : undefined;
  if (typeof obj.passEncrypted === 'string' && obj.passEncrypted.length > 0) {
    try {
      pass = decryptSecret(obj.passEncrypted);
    } catch {
      pass = undefined;
    }
  }
  return {
    provider: obj.provider === 'SES_SMTP' ? 'SES_SMTP' : 'SMTP',
    host: typeof obj.host === 'string' ? obj.host : undefined,
    port: typeof obj.port === 'number' ? obj.port : undefined,
    secure: typeof obj.secure === 'boolean' ? obj.secure : undefined,
    user: typeof obj.user === 'string' ? obj.user : undefined,
    pass,
    fromName: typeof obj.fromName === 'string' ? obj.fromName : undefined,
    fromEmail: typeof obj.fromEmail === 'string' ? obj.fromEmail : undefined,
  };
}

export async function processEmailDeliveryJob(emailLogId: string): Promise<{ status: string; messageId?: string }> {
  const emailLog = await prisma.emailLog.findUnique({
    where: { id: emailLogId },
  });
  if (!emailLog) {
    return { status: 'NOT_FOUND' };
  }
  if (emailLog.status === EmailDeliveryStatus.SENT) {
    return { status: 'ALREADY_SENT', messageId: emailLog.providerMessageId ?? undefined };
  }

  const orgSettings = await prisma.organizationSettings.findUnique({
    where: { organizationId: emailLog.organizationId },
    select: { smtpConfigJson: true },
  });
  const smtpOverride = parseOrgSmtpConfig(orgSettings?.smtpConfigJson);

  try {
    const result = await sendMailMessage({
      to: emailLog.recipientEmail,
      subject: emailLog.subject,
      text: emailLog.bodyText ?? '',
      html: emailLog.bodyHtml ?? renderEmailHtml(emailLog.subject, emailLog.bodyText ?? ''),
      smtpOverride,
    });

    await prisma.emailLog.update({
      where: { id: emailLog.id },
      data: {
        status: EmailDeliveryStatus.SENT,
        attempts: { increment: 1 },
        providerMessageId: result.messageId,
        sentAt: new Date(),
        lastError: null,
      },
    });

    return { status: 'SENT', messageId: result.messageId };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.emailLog.update({
      where: { id: emailLog.id },
      data: {
        status: EmailDeliveryStatus.FAILED,
        attempts: { increment: 1 },
        lastError: message.slice(0, 990),
      },
    });
    throw err;
  }
}

/**
 * Dispatches in-app and queued email notifications.
 * Must always be invoked AFTER the primary DB transaction commits.
 * Never throws: notification/email failures must never roll back or fail committed leave actions.
 */
export async function dispatchNotification(input: DispatchNotificationInput): Promise<{
  inAppCreated: boolean;
  emailQueued: boolean;
  deduped: boolean;
}> {
  try {
    const defaults = DEFAULT_NOTIFICATION_TEMPLATES[input.eventKey];
    const mandatory = isMandatoryEvent(input.eventKey) || Boolean(defaults?.isMandatory);

    const [customTemplates, pref] = await Promise.all([
      prisma.notificationTemplate.findMany({
        where: {
          organizationId: input.organizationId,
          eventKey: input.eventKey,
          isActive: true,
        },
      }),
      input.recipient.userId
        ? prisma.notificationPreference.findUnique({
            where: {
              organizationId_userId_eventKey: {
                organizationId: input.organizationId,
                userId: input.recipient.userId,
                eventKey: input.eventKey,
              },
            },
          })
        : Promise.resolve(null),
    ]);

    const emailTpl = customTemplates.find((t) => t.channel === NotificationChannel.EMAIL);
    const inAppTpl = customTemplates.find((t) => t.channel === NotificationChannel.IN_APP);

    const effectiveMandatory =
      mandatory || Boolean(emailTpl?.isMandatory) || Boolean(inAppTpl?.isMandatory);

    const sendInApp = Boolean(input.recipient.userId) && (effectiveMandatory || (pref?.inAppEnabled ?? true));
    const sendEmail = effectiveMandatory || (pref?.emailEnabled ?? true);

    const mergedVars = {
      recipientName: input.recipient.name || input.recipient.email,
      ...input.variables,
    };

    let inAppCreated = false;
    let emailQueued = false;
    let deduped = false;

    if (sendInApp && input.recipient.userId) {
      const titleTpl = inAppTpl?.subjectTemplate ?? defaults?.inAppTitle ?? input.eventKey;
      const bodyTpl = inAppTpl?.bodyTemplate ?? defaults?.inAppBody ?? '';
      const title = renderTemplateText(titleTpl, mergedVars, false).slice(0, 200);
      const body = renderTemplateText(bodyTpl, mergedVars, false).slice(0, 2000);

      await prisma.notification.create({
        data: {
          organizationId: input.organizationId,
          userId: input.recipient.userId,
          eventKey: input.eventKey,
          title,
          body,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          metadataJson: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        },
      });
      inAppCreated = true;
    }

    if (sendEmail && input.recipient.email) {
      const existingEmail = await prisma.emailLog.findUnique({
        where: {
          organizationId_dedupeKey: {
            organizationId: input.organizationId,
            dedupeKey: input.dedupeKey,
          },
        },
      });

      if (existingEmail) {
        deduped = true;
      } else {
        const subjectTpl = emailTpl?.subjectTemplate ?? defaults?.emailSubject ?? input.eventKey;
        const bodyTpl = emailTpl?.bodyTemplate ?? defaults?.emailBody ?? '';
        const subject = renderTemplateText(subjectTpl, mergedVars, false).slice(0, 255);
        const bodyText = renderTemplateText(bodyTpl, mergedVars, false);
        const bodyHtml = renderEmailHtml(subject, bodyText);

        const emailLog = await prisma.emailLog.create({
          data: {
            organizationId: input.organizationId,
            recipientEmail: input.recipient.email,
            eventKey: input.eventKey,
            dedupeKey: input.dedupeKey,
            subject,
            bodyText,
            bodyHtml,
            status: EmailDeliveryStatus.QUEUED,
            attempts: 0,
          },
        });

        const enqueued = await enqueueEmailJob(emailLog.id);
        emailQueued = true;

        // If Redis queue is unavailable in non-test environments, attempt best-effort direct delivery without throwing
        if (!enqueued && env.NODE_ENV !== 'test') {
          try {
            await processEmailDeliveryJob(emailLog.id);
          } catch (mailErr) {
            logger.warn(
              {
                emailLogId: emailLog.id,
                err: mailErr instanceof Error ? mailErr.message : String(mailErr),
              },
              'Direct fallback email delivery failed (logged in email_logs without rollback)',
            );
          }
        }
      }
    }

    return { inAppCreated, emailQueued, deduped };
  } catch (err) {
    logger.error(
      {
        eventKey: input.eventKey,
        dedupeKey: input.dedupeKey,
        err: err instanceof Error ? err.message : String(err),
      },
      'Notification dispatch error suppressed to protect committed transaction',
    );
    return { inAppCreated: false, emailQueued: false, deduped: false };
  }
}

export async function dispatchManyNotifications(inputs: DispatchNotificationInput[]): Promise<void> {
  if (inputs.length === 0) return;
  await Promise.allSettled(inputs.map((item) => dispatchNotification(item)));
}
