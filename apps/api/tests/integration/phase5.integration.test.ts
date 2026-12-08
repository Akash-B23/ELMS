import crypto from 'node:crypto';
import { EmailDeliveryStatus, LeaveApplicationStatus, LedgerTxType } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_EVENTS } from '@elms/shared';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import * as mailer from '../../src/engines/notification-engine/mailer.js';
import { processEmailDeliveryJob } from '../../src/engines/notification-engine/notification.service.js';

const app = createApp();
let dbAvailable = false;

beforeAll(async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbAvailable = true;
  } catch {
    dbAvailable = false;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function loginAs(identifier: string) {
  const res = await request(app).post('/api/v1/auth/login').send({
    identifier,
    password: 'ElmsDev@2026!',
  });
  expect(res.status).toBe(200);
  return {
    token: res.body.data.accessToken as string,
    user: res.body.data.user as { id: string; organizationId: string; employeeProfile?: { id: string } | null },
  };
}

describe('Phase 5 Integration & E2E: Dashboard, Cancel/Modify/Withdraw, Reversal & Notifications', () => {
  it('completes E2E flow (Apply -> Approve -> Notify -> Cancel -> Reversal) and verifies email failure does not roll back leave', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const emp = await loginAs('employee@acme.local');
    const mgr = await loginAs('manager@acme.local');

    const balancesBeforeRes = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(balancesBeforeRes.status).toBe(200);
    const annual = balancesBeforeRes.body.data.balances.find((b: any) => b.leaveType.code === 'ANNUAL');
    expect(annual).toBeDefined();
    const initialAvail = annual.availableBalance as number;

    let leaveId: string | null = null;
    try {
      // 1. Apply for a future 2026 leave (Thu Dec 17 - Fri Dec 18, 2026)
      const applyRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: annual.leaveTypeId,
          startDate: '2026-12-17',
          endDate: '2026-12-18',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Phase 5 E2E test leave',
          submitImmediately: true,
        });
      expect(applyRes.status).toBe(201);
      leaveId = applyRes.body.data.id as string;
      const units = applyRes.body.data.deductibleUnits as number;
      expect(units).toBe(2);

      // 2. Manager sees notification & approves
      const mgrNotifRes = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${mgr.token}`);
      expect(mgrNotifRes.status).toBe(200);
      expect(
        mgrNotifRes.body.data.items.some(
          (n: any) => n.entityId === leaveId && n.eventKey === NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
        ),
      ).toBe(true);

      const pendingRes = await request(app)
        .get('/api/v1/approvals/pending')
        .set('Authorization', `Bearer ${mgr.token}`);
      const assignment = pendingRes.body.data.find((a: any) => a.leaveApplication.id === leaveId);
      expect(assignment).toBeDefined();

      const approveRes = await request(app)
        .post(`/api/v1/approvals/${assignment.id}/approve`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ comment: 'Approved for Phase 5 E2E' });
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.leaveStatus).toBe(LeaveApplicationStatus.APPROVED);

      // 3. Employee receives in-app notification + email_logs entry
      const empNotifRes = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${emp.token}`);
      const approvedNotif = empNotifRes.body.data.items.find(
        (n: any) => n.entityId === leaveId && n.eventKey === NOTIFICATION_EVENTS.LEAVE_APPROVED,
      );
      expect(approvedNotif).toBeDefined();

      const emailLog = await prisma.emailLog.findFirst({
        where: {
          organizationId: emp.user.organizationId,
          eventKey: NOTIFICATION_EVENTS.LEAVE_APPROVED,
          dedupeKey: { startsWith: `leave-approved:${leaveId}:` },
        },
      });
      expect(emailLog).toBeDefined();

      // Simulate SMTP failure on email worker — leave stays APPROVED and email_logs records FAILED
      const mailSpy = vi
        .spyOn(mailer, 'sendMailMessage')
        .mockRejectedValueOnce(new Error('Simulated SMTP timeout'));
      await expect(processEmailDeliveryJob(emailLog!.id)).rejects.toThrow('Simulated SMTP timeout');
      mailSpy.mockRestore();

      const failedLog = await prisma.emailLog.findUnique({ where: { id: emailLog!.id } });
      expect(failedLog?.status).toBe(EmailDeliveryStatus.FAILED);
      expect(failedLog?.lastError).toContain('Simulated SMTP timeout');

      const leaveAfterMailFail = await prisma.leaveApplication.findUnique({ where: { id: leaveId } });
      expect(leaveAfterMailFail?.status).toBe(LeaveApplicationStatus.APPROVED);

      // 4. Cancel future leave -> transitions to CANCELLED and posts REVERSAL ledger tx
      const cancelRes = await request(app)
        .post(`/api/v1/leaves/${leaveId}/cancel`)
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ reason: 'Plans changed', mode: 'AUTO' });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.status).toBe(LeaveApplicationStatus.CANCELLED);

      const reversalTx = await prisma.leaveBalanceTransaction.findFirst({
        where: {
          organizationId: emp.user.organizationId,
          leaveApplicationId: leaveId,
          txType: LedgerTxType.REVERSAL,
        },
      });
      expect(reversalTx).toBeDefined();
      expect(Number(reversalTx!.amount)).toBe(2);

      const balancesAfterRes = await request(app)
        .get('/api/v1/balances/me?year=2026')
        .set('Authorization', `Bearer ${emp.token}`);
      const annualAfter = balancesAfterRes.body.data.balances.find((b: any) => b.leaveType.code === 'ANNUAL');
      expect(annualAfter.availableBalance).toBe(initialAvail);
    } finally {
      if (leaveId) {
        await prisma.emailLog.deleteMany({
          where: {
            organizationId: emp.user.organizationId,
            OR: [
              { dedupeKey: { contains: leaveId } },
            ],
          },
        });
        await prisma.notification.deleteMany({
          where: { organizationId: emp.user.organizationId, entityId: leaveId },
        });
        await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: leaveId } });
        await prisma.leaveApplication.deleteMany({ where: { id: leaveId } });
      }
    }
  });

  it('supports withdrawal of pending leave, modification request snapshot + atomic balance update, and mandatory notification preference locking', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const emp = await loginAs('employee@acme.local');
    const mgr = await loginAs('manager@acme.local');

    const balancesRes = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${emp.token}`);
    const annual = balancesRes.body.data.balances.find((b: any) => b.leaveType.code === 'ANNUAL');
    const initialAvail = annual.availableBalance as number;

    let withdrawLeaveId: string | null = null;
    let modLeaveId: string | null = null;

    try {
      // A. Pending Withdrawal
      const pendingLeaveRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: annual.leaveTypeId,
          startDate: '2026-12-21',
          endDate: '2026-12-21',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Withdraw test',
          submitImmediately: true,
        });
      expect(pendingLeaveRes.status).toBe(201);
      withdrawLeaveId = pendingLeaveRes.body.data.id as string;

      const withdrawRes = await request(app)
        .post(`/api/v1/leaves/${withdrawLeaveId}/withdraw`)
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ reason: 'No longer needed' });
      expect(withdrawRes.status).toBe(200);
      expect(withdrawRes.body.data.status).toBe(LeaveApplicationStatus.WITHDRAWN);

      // B. Approved Modification Request preserving originalSnapshotJson
      const approvedApplyRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: annual.leaveTypeId,
          startDate: '2026-12-28',
          endDate: '2026-12-29',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Original 2-day request',
          submitImmediately: true,
        });
      expect(approvedApplyRes.status).toBe(201);
      modLeaveId = approvedApplyRes.body.data.id as string;

      const queueRes = await request(app)
        .get('/api/v1/approvals/pending')
        .set('Authorization', `Bearer ${mgr.token}`);
      const assign = queueRes.body.data.find((a: any) => a.leaveApplication.id === modLeaveId);
      await request(app)
        .post(`/api/v1/approvals/${assign.id}/approve`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({});

      const modReqRes = await request(app)
        .post(`/api/v1/leaves/${modLeaveId}/modify`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          startDate: '2026-12-28',
          endDate: '2026-12-28',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Need only 1 day now',
        });
      expect(modReqRes.status).toBe(201);
      expect(modReqRes.body.data.originalSnapshotJson.deductibleUnits).toBe(2);
      expect(modReqRes.body.data.proposedChangesJson.deductibleUnits).toBe(1);
      const modRequestId = modReqRes.body.data.id as string;

      // Manager approves modification -> reverses 2d and consumes 1d
      const modApproveRes = await request(app)
        .post(`/api/v1/approvals/modifications/${modRequestId}/approve`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ comment: 'Updated to 1 day' });
      expect(modApproveRes.status).toBe(200);

      const balancesAfterMod = await request(app)
        .get('/api/v1/balances/me?year=2026')
        .set('Authorization', `Bearer ${emp.token}`);
      const annualAfterMod = balancesAfterMod.body.data.balances.find((b: any) => b.leaveType.code === 'ANNUAL');
      expect(annualAfterMod.availableBalance).toBe(initialAvail - 1);

      // C. Dashboard, Personal Calendar & Notification Preferences lock
      const dashRes = await request(app)
        .get('/api/v1/dashboard/employee')
        .set('Authorization', `Bearer ${emp.token}`);
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.summary).toBeDefined();

      const personalCalRes = await request(app)
        .get('/api/v1/calendars/personal?fromDate=2026-12-01&toDate=2026-12-31')
        .set('Authorization', `Bearer ${emp.token}`);
      expect(personalCalRes.status).toBe(200);
      expect(personalCalRes.body.data.events.some((e: any) => e.id === modLeaveId)).toBe(true);

      const lockedPrefRes = await request(app)
        .put('/api/v1/notifications/preferences')
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          preferences: [
            {
              eventKey: NOTIFICATION_EVENTS.SECURITY_ALERT,
              emailEnabled: false,
              inAppEnabled: false,
            },
          ],
        });
      expect(lockedPrefRes.status).toBe(422);

      const optionalPrefRes = await request(app)
        .put('/api/v1/notifications/preferences')
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          preferences: [
            {
              eventKey: NOTIFICATION_EVENTS.LEAVE_SUBMITTED,
              emailEnabled: false,
              inAppEnabled: true,
            },
          ],
        });
      expect(optionalPrefRes.status).toBe(200);
    } finally {
      if (modLeaveId) {
        const modLeaveRow = await prisma.leaveApplication.findUnique({
          where: { id: modLeaveId },
          select: { status: true, deductibleUnits: true },
        });
        if (modLeaveRow?.status === LeaveApplicationStatus.APPROVED) {
          await prisma.leaveBalanceAccount.updateMany({
            where: {
              organizationId: emp.user.organizationId,
              employeeId: emp.user.employeeProfile!.id,
              leaveTypeId: annual.leaveTypeId,
              leaveYear: 2026,
            },
            data: {
              consumed: { decrement: Number(modLeaveRow.deductibleUnits) },
              availableBalance: { increment: Number(modLeaveRow.deductibleUnits) },
            },
          });
        }
      }
      for (const id of [withdrawLeaveId, modLeaveId]) {
        if (id) {
          await prisma.emailLog.deleteMany({
            where: { organizationId: emp.user.organizationId, dedupeKey: { contains: id } },
          });
          await prisma.notification.deleteMany({
            where: { organizationId: emp.user.organizationId, entityId: id },
          });
          await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: id } });
          await prisma.leaveApplication.deleteMany({ where: { id } });
        }
      }
    }
  });
});
