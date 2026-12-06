import crypto from 'node:crypto';
import { AccountStatus, ApprovalAssignmentStatus, LeaveApplicationStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';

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
    user: res.body.data.user as { id: string; employeeProfile?: { id: string } | null },
  };
}

describe('Phase 4 Integration & Concurrency: Approval Workflow Engine, Delegation & SLA', () => {
  it('supports multi-level approval, workflow snapshot isolation, atomic ledger consume, and rejects competing approvers with 409', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const mgr = await loginAs('manager@acme.local');
    const emp = await loginAs('employee@acme.local');

    const balancesBefore = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${emp.token}`);
    const casualEntry = balancesBefore.body.data.balances.find(
      (b: any) => b.leaveType.code === 'CASUAL',
    );
    expect(casualEntry).toBeDefined();

    // Create a custom 2-step workflow (Step 1: Reporting Manager, Step 2: HR Admin) for a specific 2-day test leave
    const wfCode = `WF_TEST_${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const wfRes = await request(app)
      .post('/api/v1/admin/workflows')
      .set('Authorization', `Bearer ${hr.token}`)
      .send({
        name: 'Phase 4 Two-Step Test Workflow',
        code: wfCode,
        isDefault: false,
        routingRulesJson: {
          leaveTypeIds: [casualEntry.leaveTypeId],
          minDays: 2,
          maxDays: 2,
          priority: 500,
        },
        steps: [
          {
            stepOrder: 1,
            mode: 'SEQUENTIAL',
            approverType: 'REPORTING_MANAGER',
            slaHours: 24,
            escalationTargetType: 'HR_ADMIN',
            allowAutoApproveOnTimeout: false,
          },
          {
            stepOrder: 2,
            mode: 'SEQUENTIAL',
            approverType: 'HR_ADMIN',
            slaHours: 24,
            escalationTargetType: 'HR_ADMIN',
            allowAutoApproveOnTimeout: false,
          },
        ],
      });
    expect(wfRes.status).toBe(201);
    const workflowId = wfRes.body.data.id as string;
    let leaveId: string | null = null;

    try {
      // Submit 2-day Casual leave (Mon Dec 14 - Tue Dec 15, 2026)
      const leaveRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: casualEntry.leaveTypeId,
          startDate: '2026-12-14',
          endDate: '2026-12-15',
          reason: 'Phase 4 multi-step approval test',
          submitImmediately: true,
        });
      expect(leaveRes.status).toBe(201);
      leaveId = leaveRes.body.data.id as string;
      expect(leaveRes.body.data.status).toBe('PENDING_MANAGER_APPROVAL');
      expect(leaveRes.body.data.workflowSnapshotJson.steps).toHaveLength(2);
      // Mutate live workflow to 1 step — verify existing pending leave snapshot stays 2 steps
      const patchWf = await request(app)
        .patch(`/api/v1/admin/workflows/${workflowId}`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          steps: [
            {
              stepOrder: 1,
              mode: 'SEQUENTIAL',
              approverType: 'REPORTING_MANAGER',
              slaHours: 12,
              allowAutoApproveOnTimeout: false,
            },
          ],
        });
      expect(patchWf.status).toBe(200);

      // Self-approval attempt by employee -> 403 Forbidden
      const pendingForLeave = await prisma.approvalAssignment.findFirstOrThrow({
        where: { leaveApplicationId: leaveId, status: ApprovalAssignmentStatus.PENDING },
      });
      const selfApprove = await request(app)
        .post(`/api/v1/approvals/${pendingForLeave.id}/approve`)
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({});
      expect(selfApprove.status).toBe(403);

      // Manager sees assignment in pending queue and fires 3 concurrent approvals
      const mgrQueue = await request(app)
        .get('/api/v1/approvals/pending')
        .set('Authorization', `Bearer ${mgr.token}`);
      expect(mgrQueue.status).toBe(200);
      expect(mgrQueue.body.data.some((a: any) => a.id === pendingForLeave.id)).toBe(true);

      const concurrentResults = await Promise.all([
        request(app)
          .post(`/api/v1/approvals/${pendingForLeave.id}/approve`)
          .set('Authorization', `Bearer ${mgr.token}`)
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ comment: 'Manager approved' }),
        request(app)
          .post(`/api/v1/approvals/${pendingForLeave.id}/approve`)
          .set('Authorization', `Bearer ${mgr.token}`)
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ comment: 'Competing approval 2' }),
        request(app)
          .post(`/api/v1/approvals/${pendingForLeave.id}/approve`)
          .set('Authorization', `Bearer ${mgr.token}`)
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ comment: 'Competing approval 3' }),
      ]);

      const okCount = concurrentResults.filter((r) => r.status === 200).length;
      const conflictCount = concurrentResults.filter((r) => r.status === 409).length;
      expect(okCount).toBe(1);
      expect(conflictCount).toBe(2);

      // Leave should now be in PENDING_HR_REVIEW (Step 2 from original snapshot!)
      const afterStep1 = await request(app)
        .get(`/api/v1/leaves/${leaveId}`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(afterStep1.status).toBe(200);
      expect(afterStep1.body.data.status).toBe('PENDING_HR_REVIEW');

      // Step 2: HR Admin requests info first, employee replies, then HR Admin approves atomically
      const step2Assignment = await prisma.approvalAssignment.findFirstOrThrow({
        where: { leaveApplicationId: leaveId, stepOrder: 2, status: ApprovalAssignmentStatus.PENDING },
      });

      const infoRes = await request(app)
        .post(`/api/v1/approvals/${step2Assignment.id}/request-info`)
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ comment: 'Confirm handover coverage' });
      expect(infoRes.status).toBe(200);

      const replyRes = await request(app)
        .post(`/api/v1/leaves/${leaveId}/comments`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ body: 'Handover confirmed with team.' });
      expect(replyRes.status).toBe(201);

      const step2Key = crypto.randomUUID();
      const hrApprove = await request(app)
        .post(`/api/v1/approvals/${step2Assignment.id}/approve`)
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', step2Key)
        .send({ comment: 'Final HR approval' });
      expect(hrApprove.status).toBe(200);
      expect(hrApprove.body.data.leaveStatus).toBe('APPROVED');

      // Duplicate Idempotency-Key replay succeeds without double-consuming
      const hrReplay = await request(app)
        .post(`/api/v1/approvals/${step2Assignment.id}/approve`)
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', step2Key)
        .send({ comment: 'Final HR approval' });
      expect(hrReplay.status).toBe(200);
      expect(hrReplay.body.data.replayed).toBe(true);

      // Verify ledger updated atomically: pendingReserved restored, consumed +2
      const balancesAfter = await request(app)
        .get('/api/v1/balances/me?year=2026')
        .set('Authorization', `Bearer ${emp.token}`);
      const casualAfter = balancesAfter.body.data.balances.find(
        (b: any) => b.leaveType.code === 'CASUAL',
      );
      expect(Number(casualAfter.pendingReserved)).toBe(Number(casualEntry.pendingReserved));
      expect(Number(casualAfter.consumed)).toBe(Number(casualEntry.consumed) + 2);
      expect(Number(casualAfter.availableBalance)).toBe(Number(casualEntry.availableBalance) - 2);
    } finally {
      if (leaveId) {
        await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: leaveId } });
        await prisma.leaveBalanceAccount.updateMany({
          where: {
            employeeId: emp.user.employeeProfile!.id,
            leaveTypeId: casualEntry.leaveTypeId,
            leaveYear: 2026,
          },
          data: {
            pendingReserved: casualEntry.pendingReserved,
            consumed: casualEntry.consumed,
            availableBalance: casualEntry.availableBalance,
          },
        });
        await prisma.leaveApplication.delete({ where: { id: leaveId } });
      }
      await prisma.approvalWorkflow.delete({ where: { id: workflowId } });
    }
  });

  it('rejects with mandatory reason, releases reservation, enforces delegation, SLA escalation, HR reassignment, and blocks circular reporting', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const sa = await loginAs('superadmin@acme.local');
    const hr = await loginAs('hradmin@acme.local');
    const mgr = await loginAs('manager@acme.local');
    const emp = await loginAs('employee@acme.local');

    // 1. Circular reporting detection: superadmin (Alex) cannot report to Sofia (who reports to Marcus -> Alex)
    const cycleRes = await request(app)
      .patch(`/api/v1/employees/${sa.user.employeeProfile!.id}`)
      .set('Authorization', `Bearer ${hr.token}`)
      .send({ reportingManagerId: emp.user.employeeProfile!.id });
    expect(cycleRes.status).toBe(422);

    // 2. Delegation from Marcus to HR Admin (Priya)
    const todayIso = new Date().toISOString().slice(0, 10);
    const delRes = await request(app)
      .post('/api/v1/approvals/delegations')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        delegateId: hr.user.id,
        startDate: todayIso,
        endDate: todayIso,
        reason: 'Offsite workshop delegation',
      });
    expect(delRes.status).toBe(201);
    const delegationId = delRes.body.data.id as string;
    let leaveId: string | null = null;

    const balancesBefore = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${emp.token}`);
    const casualEntry = balancesBefore.body.data.balances.find(
      (b: any) => b.leaveType.code === 'CASUAL',
    );

    try {
      const leaveRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: casualEntry.leaveTypeId,
          startDate: '2026-12-16',
          endDate: '2026-12-16',
          reason: 'Delegation + SLA + Rejection test',
          submitImmediately: true,
        });
      expect(leaveRes.status).toBe(201);
      leaveId = leaveRes.body.data.id as string;
      const assignment = await prisma.approvalAssignment.findFirstOrThrow({
        where: { leaveApplicationId: leaveId, status: ApprovalAssignmentStatus.PENDING },
      });
      // Routed to delegated approver (HR Admin) with delegatedFromId = Marcus
      expect(assignment.assignedApproverId).toBe(hr.user.id);
      expect(assignment.delegatedFromId).toBe(mgr.user.id);

      // Force SLA overdue and run escalation check -> escalates without auto-approving!
      await prisma.approvalAssignment.update({
        where: { id: assignment.id },
        data: { dueAt: new Date(Date.now() - 3_600_000) },
      });
      const slaRes = await request(app)
        .post('/api/v1/approvals/jobs/escalate')
        .set('Authorization', `Bearer ${hr.token}`);
      expect(slaRes.status).toBe(200);
      expect(slaRes.body.data.escalatedCount).toBeGreaterThanOrEqual(1);
      expect(slaRes.body.data.autoApprovedCount).toBe(0);

      const escalatedAssignment = await prisma.approvalAssignment.findFirstOrThrow({
        where: { leaveApplicationId: leaveId, status: ApprovalAssignmentStatus.PENDING },
      });

      // HR Reassigns pending assignment to Super Admin while preserving original assignment history
      const reassignRes = await request(app)
        .post(`/api/v1/approvals/${escalatedAssignment.id}/reassign`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          newApproverUserId: sa.user.id,
          reason: 'Reassigning to VP for final review',
        });
      expect(reassignRes.status).toBe(200);
      const reassignedId = reassignRes.body.data.replacementAssignment.id as string;

      // Reject without reason -> 400
      const badReject = await request(app)
        .post(`/api/v1/approvals/${reassignedId}/reject`)
        .set('Authorization', `Bearer ${sa.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ reason: '' });
      expect(badReject.status).toBe(400);

      // Reject with reason -> REJECTED + balance reservation released
      const goodReject = await request(app)
        .post(`/api/v1/approvals/${reassignedId}/reject`)
        .set('Authorization', `Bearer ${sa.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ reason: 'Project freeze window' });
      expect(goodReject.status).toBe(200);
      expect(goodReject.body.data.leaveStatus).toBe(LeaveApplicationStatus.REJECTED);

      const balancesAfter = await request(app)
        .get('/api/v1/balances/me?year=2026')
        .set('Authorization', `Bearer ${emp.token}`);
      const casualAfter = balancesAfter.body.data.balances.find(
        (b: any) => b.leaveType.code === 'CASUAL',
      );
      expect(Number(casualAfter.pendingReserved)).toBe(Number(casualEntry.pendingReserved));
      expect(Number(casualAfter.availableBalance)).toBe(Number(casualEntry.availableBalance));

      // Team overview & team calendar privacy check for Manager
      const overviewRes = await request(app)
        .get('/api/v1/approvals/team-overview')
        .set('Authorization', `Bearer ${mgr.token}`);
      expect(overviewRes.status).toBe(200);
      expect(overviewRes.body.data.summary.teamCount).toBeGreaterThanOrEqual(1);

      const teamCalRes = await request(app)
        .get('/api/v1/calendars/team?fromDate=2026-12-01&toDate=2026-12-31')
        .set('Authorization', `Bearer ${mgr.token}`);
      expect(teamCalRes.status).toBe(200);
      expect(teamCalRes.body.data.sensitiveReasonsMasked).toBe(true);
    } finally {
      if (leaveId) {
        await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: leaveId } });
        await prisma.leaveBalanceAccount.updateMany({
          where: {
            employeeId: emp.user.employeeProfile!.id,
            leaveTypeId: casualEntry.leaveTypeId,
            leaveYear: 2026,
          },
          data: {
            pendingReserved: casualEntry.pendingReserved,
            availableBalance: casualEntry.availableBalance,
          },
        });
        await prisma.leaveApplication.delete({ where: { id: leaveId } });
      }
      await prisma.approvalDelegation.delete({ where: { id: delegationId } });
    }
  });

  it('enforces cross-tenant isolation on workflows, assignments, and delegations', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const mgr = await loginAs('manager@acme.local');
    const orgBSlug = `orgb-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = await prisma.organization.create({
      data: {
        name: 'Beta Tenant Corp',
        slug: orgBSlug,
        code: orgBSlug.toUpperCase(),
      },
    });
    const passwordHash = await argon2.hash('ElmsDev@2026!', { type: argon2.argon2id });
    const orgBWorkflow = await prisma.approvalWorkflow.create({
      data: {
        organizationId: orgB.id,
        name: 'Beta Default Workflow',
        code: 'BETA-WF',
        steps: {
          create: {
            stepOrder: 1,
            approverType: 'HR_ADMIN',
          },
        },
      },
    });
    const orgBUser = await prisma.user.create({
      data: {
        organizationId: orgB.id,
        officialEmail: `admin@${orgBSlug}.local`,
        passwordHash,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    try {
      // Org A HR Admin requesting Org B workflow -> 404
      const crossWf = await request(app)
        .get(`/api/v1/admin/workflows/${orgBWorkflow.id}`)
        .set('Authorization', `Bearer ${hr.token}`);
      expect(crossWf.status).toBe(404);

      // Org A Manager attempting to delegate to Org B user -> 404
      const todayIso = new Date().toISOString().slice(0, 10);
      const crossDel = await request(app)
        .post('/api/v1/approvals/delegations')
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({
          delegateId: orgBUser.id,
          startDate: todayIso,
          endDate: todayIso,
        });
      expect(crossDel.status).toBe(404);
    } finally {
      await prisma.approvalWorkflow.delete({ where: { id: orgBWorkflow.id } });
      await prisma.user.delete({ where: { id: orgBUser.id } });
      await prisma.organization.delete({ where: { id: orgB.id } });
    }
  });
});
