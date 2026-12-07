import {
  MANDATORY_NOTIFICATION_EVENTS,
  NOTIFICATION_EVENTS,
  type NotificationEventKey,
} from '@elms/shared';

export interface DefaultTemplateSpec {
  eventKey: NotificationEventKey;
  inAppTitle: string;
  inAppBody: string;
  emailSubject: string;
  emailBody: string;
  isMandatory: boolean;
}

export const DEFAULT_NOTIFICATION_TEMPLATES: Record<NotificationEventKey, DefaultTemplateSpec> = {
  [NOTIFICATION_EVENTS.LEAVE_SUBMITTED]: {
    eventKey: NOTIFICATION_EVENTS.LEAVE_SUBMITTED,
    inAppTitle: 'Leave request {{referenceNumber}} submitted',
    inAppBody:
      'Your {{leaveTypeName}} request ({{startDate}} to {{endDate}}, {{deductibleUnits}}d) was submitted for approval.',
    emailSubject: '[ELMS] Leave Request {{referenceNumber}} Submitted',
    emailBody:
      'Hello {{recipientName}},\n\nYour {{leaveTypeName}} request ({{referenceNumber}}) from {{startDate}} to {{endDate}} ({{deductibleUnits}} day(s)) has been submitted and routed for approval.\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.APPROVAL_REQUIRED]: {
    eventKey: NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
    inAppTitle: 'Approval needed: {{applicantName}} ({{referenceNumber}})',
    inAppBody:
      '{{applicantName}} requested {{leaveTypeName}} ({{startDate}} to {{endDate}}, {{deductibleUnits}}d). Action required.',
    emailSubject: '[ELMS] Approval Required: {{applicantName}} - {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\n{{applicantName}} has a leave request ({{referenceNumber}}) awaiting your review:\n- Leave Type: {{leaveTypeName}}\n- Dates: {{startDate}} to {{endDate}}\n- Units: {{deductibleUnits}} day(s)\n\nPlease sign in to ELMS to approve, reject, or request information.\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.LEAVE_APPROVED]: {
    eventKey: NOTIFICATION_EVENTS.LEAVE_APPROVED,
    inAppTitle: 'Leave {{referenceNumber}} approved',
    inAppBody:
      'Your {{leaveTypeName}} request ({{startDate}} to {{endDate}}, {{deductibleUnits}}d) has been approved.',
    emailSubject: '[ELMS] Leave Approved: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\nGood news! Your {{leaveTypeName}} request ({{referenceNumber}}) from {{startDate}} to {{endDate}} ({{deductibleUnits}} day(s)) has been approved.\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.LEAVE_REJECTED]: {
    eventKey: NOTIFICATION_EVENTS.LEAVE_REJECTED,
    inAppTitle: 'Leave {{referenceNumber}} rejected',
    inAppBody:
      'Your {{leaveTypeName}} request ({{startDate}} to {{endDate}}) was rejected. Reason: {{reason}}',
    emailSubject: '[ELMS] Leave Rejected: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\nYour {{leaveTypeName}} request ({{referenceNumber}}) from {{startDate}} to {{endDate}} was rejected.\nReason: {{reason}}\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.LEAVE_INFO_REQUESTED]: {
    eventKey: NOTIFICATION_EVENTS.LEAVE_INFO_REQUESTED,
    inAppTitle: 'Information requested on {{referenceNumber}}',
    inAppBody: '{{actorName}} requested clarification: {{comment}}',
    emailSubject: '[ELMS] Clarification Requested: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\n{{actorName}} requested additional information on leave request {{referenceNumber}}:\n"{{comment}}"\n\nPlease reply in ELMS.\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.LEAVE_WITHDRAWN]: {
    eventKey: NOTIFICATION_EVENTS.LEAVE_WITHDRAWN,
    inAppTitle: 'Leave {{referenceNumber}} withdrawn',
    inAppBody: '{{applicantName}} withdrew leave request {{referenceNumber}} ({{startDate}} to {{endDate}}).',
    emailSubject: '[ELMS] Leave Withdrawn: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\n{{applicantName}} has withdrawn leave request {{referenceNumber}} ({{startDate}} to {{endDate}}). No further action is required.\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.LEAVE_CANCELLED]: {
    eventKey: NOTIFICATION_EVENTS.LEAVE_CANCELLED,
    inAppTitle: 'Leave {{referenceNumber}} cancelled',
    inAppBody:
      'Approved leave {{referenceNumber}} ({{startDate}} to {{endDate}}) was cancelled and balance restored.',
    emailSubject: '[ELMS] Leave Cancelled: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\nLeave request {{referenceNumber}} ({{leaveTypeName}}, {{startDate}} to {{endDate}}) has been cancelled.\nReason: {{reason}}\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.CANCELLATION_REQUESTED]: {
    eventKey: NOTIFICATION_EVENTS.CANCELLATION_REQUESTED,
    inAppTitle: 'Cancellation request: {{applicantName}} ({{referenceNumber}})',
    inAppBody: '{{applicantName}} requested cancellation of {{referenceNumber}} ({{startDate}} to {{endDate}}).',
    emailSubject: '[ELMS] Cancellation Request: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\n{{applicantName}} has requested to cancel approved leave {{referenceNumber}} ({{startDate}} to {{endDate}}).\nReason: {{reason}}\n\nPlease review in ELMS.\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.CANCELLATION_DECISION]: {
    eventKey: NOTIFICATION_EVENTS.CANCELLATION_DECISION,
    inAppTitle: 'Cancellation {{decision}} for {{referenceNumber}}',
    inAppBody: 'Your cancellation request for {{referenceNumber}} was {{decision}}. {{comment}}',
    emailSubject: '[ELMS] Cancellation Request {{decision}}: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\nYour cancellation request for leave {{referenceNumber}} ({{startDate}} to {{endDate}}) has been {{decision}}.\nNotes: {{comment}}\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.MODIFICATION_REQUESTED]: {
    eventKey: NOTIFICATION_EVENTS.MODIFICATION_REQUESTED,
    inAppTitle: 'Modification request: {{applicantName}} ({{referenceNumber}})',
    inAppBody:
      '{{applicantName}} requested to modify {{referenceNumber}} to {{proposedStartDate}} → {{proposedEndDate}} ({{proposedUnits}}d).',
    emailSubject: '[ELMS] Modification Request: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\n{{applicantName}} requested changes to approved leave {{referenceNumber}}:\n- Proposed Dates: {{proposedStartDate}} to {{proposedEndDate}} ({{proposedUnits}}d)\n- Reason: {{reason}}\n\nPlease review in ELMS.\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.MODIFICATION_DECISION]: {
    eventKey: NOTIFICATION_EVENTS.MODIFICATION_DECISION,
    inAppTitle: 'Modification {{decision}} for {{referenceNumber}}',
    inAppBody: 'Your modification request for {{referenceNumber}} was {{decision}}. {{comment}}',
    emailSubject: '[ELMS] Modification Request {{decision}}: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\nYour modification request for leave {{referenceNumber}} has been {{decision}}.\nNotes: {{comment}}\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.APPROVAL_ESCALATED]: {
    eventKey: NOTIFICATION_EVENTS.APPROVAL_ESCALATED,
    inAppTitle: 'SLA Escalation: {{referenceNumber}}',
    inAppBody: 'Approval for {{applicantName}} ({{referenceNumber}}) exceeded SLA and was escalated.',
    emailSubject: '[ELMS] Approval SLA Escalation: {{referenceNumber}}',
    emailBody:
      'Hello {{recipientName}},\n\nPending approval for {{applicantName}} ({{referenceNumber}}) exceeded its SLA deadline and has been escalated.\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.DELEGATION_UPDATED]: {
    eventKey: NOTIFICATION_EVENTS.DELEGATION_UPDATED,
    inAppTitle: 'Approval delegation updated',
    inAppBody: '{{actorName}} configured an approval delegation ({{startDate}} to {{endDate}}).',
    emailSubject: '[ELMS] Approval Delegation Updated',
    emailBody:
      'Hello {{recipientName}},\n\nAn approval delegation involving your account has been configured for {{startDate}} to {{endDate}}.\n\nRegards,\nELMS Notifications',
    isMandatory: false,
  },
  [NOTIFICATION_EVENTS.BALANCE_ADJUSTED]: {
    eventKey: NOTIFICATION_EVENTS.BALANCE_ADJUSTED,
    inAppTitle: 'Leave balance adjusted ({{leaveTypeName}})',
    inAppBody: 'HR posted a {{adjustmentType}} of {{amount}} day(s) for {{leaveYear}}. Reason: {{reason}}',
    emailSubject: '[ELMS] Leave Balance Adjusted: {{leaveTypeName}}',
    emailBody:
      'Hello {{recipientName}},\n\nYour {{leaveTypeName}} balance for {{leaveYear}} has been updated ({{adjustmentType}}: {{amount}} day(s)).\nReason: {{reason}}\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.ENCASHMENT_DECISION]: {
    eventKey: NOTIFICATION_EVENTS.ENCASHMENT_DECISION,
    inAppTitle: 'Encashment {{decision}} ({{leaveTypeName}})',
    inAppBody: 'Your encashment request for {{days}} day(s) of {{leaveTypeName}} ({{leaveYear}}) was {{decision}}. {{comment}}',
    emailSubject: '[ELMS] Leave Encashment {{decision}}: {{leaveTypeName}}',
    emailBody:
      'Hello {{recipientName}},\n\nYour encashment request for {{days}} day(s) of {{leaveTypeName}} ({{leaveYear}}) has been {{decision}}.\nNotes: {{comment}}\n\nRegards,\nELMS Notifications',
    isMandatory: true,
  },
  [NOTIFICATION_EVENTS.SECURITY_ALERT]: {
    eventKey: NOTIFICATION_EVENTS.SECURITY_ALERT,
    inAppTitle: 'Security notice: {{alertTitle}}',
    inAppBody: '{{alertMessage}}',
    emailSubject: '[ELMS Security] {{alertTitle}}',
    emailBody:
      'Hello {{recipientName}},\n\n{{alertMessage}}\n\nIf you did not initiate this action, contact your administrator immediately.\n\nRegards,\nELMS Security',
    isMandatory: true,
  },
};

export function isMandatoryEvent(eventKey: string): boolean {
  return MANDATORY_NOTIFICATION_EVENTS.includes(eventKey as NotificationEventKey);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderTemplateText(
  template: string,
  variables: Record<string, string | number | boolean | null | undefined>,
  escapeValues = false,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const val = variables[key];
    if (val === null || val === undefined) return '';
    const str = String(val);
    return escapeValues ? escapeHtml(str) : str;
  });
}

export function renderEmailHtml(subject: string, textBody: string): string {
  const safeSubject = escapeHtml(subject);
  const paragraphs = textBody
    .split('\n')
    .map((line) => `<p style="margin:0 0 10px 0;line-height:1.5;">${escapeHtml(line) || '&nbsp;'}</p>`)
    .join('');

  return `<!DOCTYPE html>
<html>
  <body style="font-family:Inter,Arial,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;">
    <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#4f46e5;color:#ffffff;padding:16px 24px;font-weight:600;font-size:15px;">
        ${safeSubject}
      </div>
      <div style="padding:24px;font-size:14px;color:#334155;">
        ${paragraphs}
      </div>
    </div>
  </body>
</html>`;
}
