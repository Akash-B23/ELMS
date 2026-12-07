import type { NotificationEventKey } from '@elms/shared';

export interface NotificationRecipient {
  userId?: string | null;
  email: string;
  name?: string | null;
}

export interface DispatchNotificationInput {
  organizationId: string;
  eventKey: NotificationEventKey;
  dedupeKey: string;
  recipient: NotificationRecipient;
  variables: Record<string, string | number | boolean | null | undefined>;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface OrgSmtpConfig {
  provider?: 'SMTP' | 'SES_SMTP';
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  fromName?: string;
  fromEmail?: string;
}
