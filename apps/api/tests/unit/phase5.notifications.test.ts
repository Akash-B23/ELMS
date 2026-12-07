import { LeaveApplicationStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_EVENTS } from '@elms/shared';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  dispatchNotification,
  isMandatoryEvent,
  renderEmailHtml,
  renderTemplateText,
} from '../../src/engines/notification-engine/index.js';
import { isValidLeaveTransition } from '../../src/engines/approval-workflow/index.js';
import { prisma } from '../../src/config/prisma.js';

describe('Phase 5 Unit: Notification Engine, Templates, Isolation & Change Transitions', () => {
  it('renders templates safely and escapes HTML in email body', () => {
    const tpl = DEFAULT_NOTIFICATION_TEMPLATES[NOTIFICATION_EVENTS.LEAVE_APPROVED];
    const subject = renderTemplateText(tpl.emailSubject, { referenceNumber: 'LV-2026-ABC123' });
    expect(subject).toBe('[ELMS] Leave Approved: LV-2026-ABC123');

    const html = renderEmailHtml('Hello <script>alert(1)</script>', 'Line 1 & <img src=x>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Line 1 &amp; &lt;img src=x&gt;');
  });

  it('locks mandatory security and approval notification events on', () => {
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.SECURITY_ALERT)).toBe(true);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.APPROVAL_REQUIRED)).toBe(true);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.LEAVE_APPROVED)).toBe(true);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.LEAVE_REJECTED)).toBe(true);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.CANCELLATION_DECISION)).toBe(true);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.MODIFICATION_DECISION)).toBe(true);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.LEAVE_SUBMITTED)).toBe(false);
    expect(isMandatoryEvent(NOTIFICATION_EVENTS.LEAVE_WITHDRAWN)).toBe(false);
  });

  it('suppresses notification/DB failures in dispatchNotification so committed leave transactions never roll back', async () => {
    const tplSpy = vi
      .spyOn(prisma.notificationTemplate, 'findMany')
      .mockRejectedValueOnce(new Error('Simulated notification DB failure'));
    const prefSpy = vi
      .spyOn(prisma.notificationPreference, 'findUnique')
      .mockResolvedValueOnce(null);

    const res = await dispatchNotification({
      organizationId: '00000000-0000-0000-0000-000000000001',
      eventKey: NOTIFICATION_EVENTS.LEAVE_APPROVED,
      dedupeKey: 'test-failure-isolation',
      recipient: { userId: '00000000-0000-0000-0000-000000000002', email: 'emp@acme.local' },
      variables: { referenceNumber: 'LV-2026-FAILSAFE' },
    });

    expect(res).toEqual({ inAppCreated: false, emailQueued: false, deduped: false });
    tplSpy.mockRestore();
    prefSpy.mockRestore();
  });

  it('validates Phase 5 withdrawal and cancellation state machine transitions', () => {
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
        LeaveApplicationStatus.WITHDRAWN,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(LeaveApplicationStatus.APPROVED, LeaveApplicationStatus.CANCELLED),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.APPROVED,
        LeaveApplicationStatus.CANCELLATION_REQUESTED,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.CANCELLATION_REQUESTED,
        LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
        LeaveApplicationStatus.CANCELLED,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(
        LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
        LeaveApplicationStatus.APPROVED,
      ),
    ).toBe(true);
    expect(
      isValidLeaveTransition(LeaveApplicationStatus.WITHDRAWN, LeaveApplicationStatus.APPROVED),
    ).toBe(false);
  });
});
