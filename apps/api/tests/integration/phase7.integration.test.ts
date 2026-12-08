import crypto from 'node:crypto';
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
    user: res.body.data.user as {
      id: string;
      organizationId: string;
      employeeProfile?: { id: string } | null;
    },
  };
}

describe('Phase 7 HTTP Middleware & Auth Contracts', () => {
  it('rejects unauthenticated requests to all reporting and export endpoints with 401', async () => {
    const endpoints: Array<{ method: 'get' | 'post'; path: string }> = [
      { method: 'get', path: '/api/v1/reports/personal-statement' },
      { method: 'get', path: '/api/v1/reports/utilization' },
      { method: 'get', path: '/api/v1/reports/team-utilization' },
      { method: 'get', path: '/api/v1/reports/department-summary' },
      { method: 'get', path: '/api/v1/reports/absence-trends' },
      { method: 'get', path: '/api/v1/reports/pending-approvals' },
      { method: 'get', path: '/api/v1/reports/encashment' },
      { method: 'post', path: '/api/v1/reports/export' },
      { method: 'get', path: '/api/v1/reports/exports' },
    ];

    for (const ep of endpoints) {
      const res = await request(app)[ep.method](ep.path).send({});
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });
});

describe('Phase 7 Integration Tests: Ledger Reconciliation, RBAC Scope & CSV/PDF Exports', () => {
  it('reconciles personal statement, utilization, department summary, and encashment 100% with ledger totals', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const emp = await loginAs('employee@acme.local');
    const orgId = hr.user.organizationId;
    const empProfileId = emp.user.employeeProfile!.id;

    // 1. Employee personal statement matches DB accounts and transactions exactly
    const stmtRes = await request(app)
      .get('/api/v1/reports/personal-statement?year=2026')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(stmtRes.status).toBe(200);
    expect(stmtRes.body.data.summary.allReconciled).toBe(true);

    const dbEmpAccounts = await prisma.leaveBalanceAccount.findMany({
      where: { organizationId: orgId, employeeId: empProfileId, leaveYear: 2026 },
    });
    const dbEmpAvail = Math.round(
      dbEmpAccounts.reduce((s, a) => s + Number(a.availableBalance), 0) * 1000,
    ) / 1000;
    const dbEmpConsumed = Math.round(
      dbEmpAccounts.reduce((s, a) => s + Number(a.consumed), 0) * 1000,
    ) / 1000;

    expect(stmtRes.body.data.summary.availableBalance).toBe(dbEmpAvail);
    expect(stmtRes.body.data.summary.consumed).toBe(dbEmpConsumed);

    // 2. HR org utilization reconciles with sum across all active employees in org
    const utilRes = await request(app)
      .get('/api/v1/reports/utilization?year=2026&page=1&limit=100')
      .set('Authorization', `Bearer ${hr.token}`);
    expect(utilRes.status).toBe(200);
    expect(utilRes.body.data.summary.reconciled).toBe(true);

    const dbOrgAccounts = await prisma.leaveBalanceAccount.findMany({
      where: {
        organizationId: orgId,
        leaveYear: 2026,
        employee: { deletedAt: null },
      },
    });
    const expectedOrgAvail = Math.round(
      dbOrgAccounts.reduce((s, a) => s + Number(a.availableBalance), 0) * 1000,
    ) / 1000;
    const expectedOrgConsumed = Math.round(
      dbOrgAccounts.reduce((s, a) => s + Number(a.consumed), 0) * 1000,
    ) / 1000;
    const expectedOrgEncashed = Math.round(
      dbOrgAccounts.reduce((s, a) => s + Number(a.encashed), 0) * 1000,
    ) / 1000;

    expect(utilRes.body.data.summary.totalAvailable).toBe(expectedOrgAvail);
    expect(utilRes.body.data.summary.totalConsumed).toBe(expectedOrgConsumed);

    // 3. Department summary & encashment report reconcile with exact same org totals
    const deptRes = await request(app)
      .get('/api/v1/reports/department-summary?year=2026')
      .set('Authorization', `Bearer ${hr.token}`);
    expect(deptRes.status).toBe(200);
    expect(deptRes.body.data.summary.reconciled).toBe(true);
    expect(deptRes.body.data.summary.availableBalance).toBe(expectedOrgAvail);
    expect(deptRes.body.data.summary.consumed).toBe(expectedOrgConsumed);

    const encRes = await request(app)
      .get('/api/v1/reports/encashment?year=2026')
      .set('Authorization', `Bearer ${hr.token}`);
    expect(encRes.status).toBe(200);
    expect(encRes.body.data.summary.totalEncashedLedger).toBe(expectedOrgEncashed);

    // 4. Absence trends & pending approvals return real backend aggregates
    const trendsRes = await request(app)
      .get('/api/v1/reports/absence-trends?year=2026')
      .set('Authorization', `Bearer ${hr.token}`);
    expect(trendsRes.status).toBe(200);
    expect(trendsRes.body.data.monthlyTrends).toHaveLength(12);
    expect(trendsRes.body.data.summary.ledgerConsumed).toBe(expectedOrgConsumed);

    const pendingRes = await request(app)
      .get('/api/v1/reports/pending-approvals')
      .set('Authorization', `Bearer ${hr.token}`);
    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.summary.totalPendingCount).toBeGreaterThanOrEqual(0);
  });

  it('enforces RBAC DataScope (SELF vs TEAM vs ORG), sensitive reason redaction, and cross-tenant isolation', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const mgr = await loginAs('manager@acme.local');
    const emp = await loginAs('employee@acme.local');

    const mgrProfileId = mgr.user.employeeProfile!.id;
    const empProfileId = emp.user.employeeProfile!.id;

    // Employee (SELF) cannot query Manager's personal statement or utilization -> 403 Forbidden
    const empForbidStmt = await request(app)
      .get(`/api/v1/reports/personal-statement?year=2026&employeeId=${mgrProfileId}`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empForbidStmt.status).toBe(403);

    const empForbidUtil = await request(app)
      .get(`/api/v1/reports/utilization?year=2026&employeeId=${mgrProfileId}`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empForbidUtil.status).toBe(403);

    // Employee (SELF) calling /reports/utilization without employeeId only receives own rows
    const empSelfUtil = await request(app)
      .get('/api/v1/reports/utilization?year=2026&limit=100')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empSelfUtil.status).toBe(200);
    for (const row of empSelfUtil.body.data.items) {
      expect(row.employee.id).toBe(empProfileId);
    }

    // Manager (TEAM) calling /reports/team-utilization sees direct report(s) and redacted reasons
    const mgrTeamRes = await request(app)
      .get('/api/v1/reports/team-utilization?year=2026&fromDate=2026-01-01&toDate=2026-12-31')
      .set('Authorization', `Bearer ${mgr.token}`);
    expect(mgrTeamRes.status).toBe(200);
    const memberIds = mgrTeamRes.body.data.members.map((m: any) => m.employeeId);
    expect(memberIds).toContain(empProfileId);
    expect(memberIds).not.toContain(hr.user.employeeProfile!.id);
    for (const abs of mgrTeamRes.body.data.upcomingAbsences) {
      if (abs.employee.id !== mgrProfileId) {
        expect(abs.reason).toBe('[Restricted]');
      }
    }

    // Cross-tenant isolation: create a second org and verify cross-tenant export & employee access are blocked
    const suffix = crypto.randomBytes(3).toString('hex').toLowerCase();
    const createdOrg = await prisma.organization.create({
      data: {
        name: `Other Corp ${suffix}`,
        slug: `other-corp-${suffix}`,
        code: `OTH${suffix.toUpperCase()}`,
      },
    });
    const createdJobIds: string[] = [];

    try {
      const hrExport = await request(app)
        .post('/api/v1/reports/export')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          reportType: 'UTILIZATION',
          format: 'CSV',
          filters: { year: 2026 },
        });
      expect(hrExport.status).toBe(201);
      const jobId = hrExport.body.data.job.id as string;
      createdJobIds.push(jobId);

      // Employee (SELF) cannot access HR's export job -> 403 Forbidden
      const empJobRes = await request(app)
        .get(`/api/v1/reports/exports/${jobId}`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(empJobRes.status).toBe(403);

      const empDlRes = await request(app)
        .get(`/api/v1/reports/exports/${jobId}/download`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(empDlRes.status).toBe(403);

      // Cross-tenant header rejected for HR Admin -> 403 Forbidden
      const crossTenantRes = await request(app)
        .get('/api/v1/reports/utilization?year=2026')
        .set('Authorization', `Bearer ${hr.token}`)
        .set('X-Organization-Id', createdOrg.id);
      expect(crossTenantRes.status).toBe(403);
    } finally {
      if (createdJobIds.length) {
        await prisma.exportJob.deleteMany({ where: { id: { in: createdJobIds } } });
      }
      await prisma.organization.delete({ where: { id: createdOrg.id } });
    }
  });

  it('generates and streams scoped CSV and PDF report exports via export_jobs', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const emp = await loginAs('employee@acme.local');
    const createdJobIds: string[] = [];

    try {
      // 1. CSV export of PERSONAL_STATEMENT
      const csvRes = await request(app)
        .post('/api/v1/reports/export')
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          reportType: 'PERSONAL_STATEMENT',
          format: 'CSV',
          filters: { year: 2026 },
        });
      expect(csvRes.status).toBe(201);
      expect(csvRes.body.data.job.status).toBe('COMPLETED');
      const csvJobId = csvRes.body.data.job.id as string;
      createdJobIds.push(csvJobId);

      const csvDl = await request(app)
        .get(`/api/v1/reports/exports/${csvJobId}/download`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(csvDl.status).toBe(200);
      expect(csvDl.headers['content-type']).toContain('text/csv');
      expect(csvDl.text).toContain('Code,Leave Type,Opening,Accrued');
      expect(csvDl.text).toContain('ANNUAL');

      // 2. PDF export of ABSENCE_TRENDS
      const pdfRes = await request(app)
        .post('/api/v1/reports/export')
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          reportType: 'ABSENCE_TRENDS',
          format: 'PDF',
          filters: { year: 2026 },
        });
      expect(pdfRes.status).toBe(201);
      expect(pdfRes.body.data.job.status).toBe('COMPLETED');
      const pdfJobId = pdfRes.body.data.job.id as string;
      createdJobIds.push(pdfJobId);

      const pdfDl = await request(app)
        .get(`/api/v1/reports/exports/${pdfJobId}/download`)
        .set('Authorization', `Bearer ${emp.token}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(pdfDl.status).toBe(200);
      expect(pdfDl.headers['content-type']).toContain('application/pdf');
      expect(Buffer.isBuffer(pdfDl.body)).toBe(true);
      expect((pdfDl.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

      // 3. Export history lists both jobs
      const listRes = await request(app)
        .get('/api/v1/reports/exports')
        .set('Authorization', `Bearer ${emp.token}`);
      expect(listRes.status).toBe(200);
      const ids = listRes.body.data.map((j: any) => j.id);
      expect(ids).toContain(csvJobId);
      expect(ids).toContain(pdfJobId);
    } finally {
      if (createdJobIds.length) {
        await prisma.exportJob.deleteMany({ where: { id: { in: createdJobIds } } });
      }
    }
  });

  it('reconciles active approved leaves, adjustments, and team overlapping absences accurately', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const mgr = await loginAs('manager@acme.local');
    const emp = await loginAs('employee@acme.local');
    const orgId = hr.user.organizationId;
    const empProfileId = emp.user.employeeProfile!.id;

    const casual = await prisma.leaveType.findFirstOrThrow({
      where: { organizationId: orgId, code: 'CASUAL' },
    });

    // Ensure a clean second direct report under manager so we can test overlapping team absences
    const suffix = crypto.randomBytes(3).toString('hex').toLowerCase();
    const [engDept, sweDesig, hqLoc, permType, stdPolicy, empRole] = await Promise.all([
      prisma.department.findFirstOrThrow({ where: { organizationId: orgId, code: 'ENG' } }),
      prisma.designation.findFirstOrThrow({ where: { organizationId: orgId, code: 'SWE' } }),
      prisma.location.findFirstOrThrow({ where: { organizationId: orgId, code: 'NYC-HQ' } }),
      prisma.employmentType.findFirstOrThrow({ where: { organizationId: orgId, code: 'PERMANENT' } }),
      prisma.leavePolicy.findFirstOrThrow({ where: { organizationId: orgId, code: 'STANDARD' } }),
      prisma.role.findFirstOrThrow({ where: { organizationId: orgId, code: 'EMPLOYEE' } }),
    ]);

    let secondEmpId: string | null = null;
    let secondUserId: string | null = null;
    let empLeaveId: string | null = null;
    let secondLeaveId: string | null = null;
    let adjLedgerTxId: string | null = null;

    try {
      const onboardRes = await request(app)
        .post('/api/v1/employees')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          employeeId: `EMP-RPT-${suffix.toUpperCase()}`,
          legalName: `Report Teammate ${suffix}`,
          officialEmail: `rpt.${suffix}@acme.local`,
          joiningDate: '2026-01-05',
          departmentId: engDept.id,
          designationId: sweDesig.id,
          locationId: hqLoc.id,
          employmentTypeId: permType.id,
          employmentStatus: 'ACTIVE',
          country: 'United States',
          timezone: 'America/New_York',
          reportingManagerId: mgr.user.employeeProfile!.id,
          leavePolicyId: stdPolicy.id,
          roleIds: [empRole.id],
          sendInvite: false,
        });
      expect(onboardRes.status).toBe(201);
      secondEmpId = onboardRes.body.data.employee.id as string;
      secondUserId = onboardRes.body.data.employee.userId as string;

      // HR posts +1.0 CASUAL adjustment for emp
      const adjRes = await request(app)
        .post('/api/v1/balances/adjustments')
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          employeeId: empProfileId,
          leaveTypeId: casual.id,
          leaveYear: 2026,
          adjustmentType: 'CREDIT',
          amount: 1,
          reason: 'Phase 7 live reconciliation credit',
        });
      expect(adjRes.status).toBe(201);
      adjLedgerTxId = adjRes.body.data.ledgerTxId as string;

      // Employee applies for 2026-11-10 -> 2026-11-11 (2 days CASUAL) and Manager approves it
      const leaveRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${emp.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: casual.id,
          startDate: '2026-11-10',
          endDate: '2026-11-11',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Phase 7 personal medical errand',
          submitImmediately: true,
        });
      expect(leaveRes.status).toBe(201);
      empLeaveId = leaveRes.body.data.id as string;

      const assign = await prisma.approvalAssignment.findFirstOrThrow({
        where: { leaveApplicationId: empLeaveId, status: 'PENDING' },
      });
      const appRes = await request(app)
        .post(`/api/v1/approvals/${assign.id}/approve`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ comment: 'Approved for Phase 7 test' });
      expect(appRes.status).toBe(200);

      // Create an overlapping leave application for secondEmp on 2026-11-11
      const overlapLeave = await prisma.leaveApplication.create({
        data: {
          organizationId: orgId,
          referenceNumber: `ELMS-OV-${suffix.toUpperCase()}`,
          employeeId: secondEmpId,
          leaveTypeId: casual.id,
          policyVersionId: leaveRes.body.data.policyVersionId,
          policySnapshotJson: {},
          workflowSnapshotJson: {},
          leaveYear: 2026,
          startDate: new Date('2026-11-11T00:00:00.000Z'),
          endDate: new Date('2026-11-12T00:00:00.000Z'),
          timezone: 'America/New_York',
          calendarDays: 2,
          workingDays: 2,
          weekendDays: 0,
          holidayDays: 0,
          sandwichDays: 0,
          requestedUnits: 2,
          deductibleUnits: 2,
          reason: 'Overlapping teammate absence',
          status: 'APPROVED',
        },
      });
      secondLeaveId = overlapLeave.id;

      // Verify personal statement reconciles 100% after CREDIT + RESERVE + RELEASE + CONSUME
      const stmtRes = await request(app)
        .get(`/api/v1/reports/personal-statement?year=2026&leaveTypeId=${casual.id}`)
        .set('Authorization', `Bearer ${emp.token}`);
      expect(stmtRes.status).toBe(200);
      expect(stmtRes.body.data.summary.allReconciled).toBe(true);
      expect(stmtRes.body.data.balances[0].adjusted).toBe(1);
      expect(stmtRes.body.data.balances[0].consumed).toBe(2);
      expect(stmtRes.body.data.balances[0].availableBalance).toBe(7);

      // Verify team utilization detects overlap on 2026-11-11 and redacts reason for Manager
      const teamRes = await request(app)
        .get('/api/v1/reports/team-utilization?year=2026&fromDate=2026-11-01&toDate=2026-11-30')
        .set('Authorization', `Bearer ${mgr.token}`);
      expect(teamRes.status).toBe(200);
      const ov11 = teamRes.body.data.overlaps.find((o: any) => o.date === '2026-11-11');
      expect(ov11).toBeDefined();
      expect(ov11.overlapCount).toBe(2);
      for (const abs of teamRes.body.data.upcomingAbsences) {
        expect(abs.reason).toBe('[Restricted]');
      }

      // Verify November absence trends reflect the 2 paid days
      const trendsRes = await request(app)
        .get('/api/v1/reports/absence-trends?year=2026')
        .set('Authorization', `Bearer ${hr.token}`);
      expect(trendsRes.status).toBe(200);
      const nov = trendsRes.body.data.monthlyTrends.find((m: any) => m.month === 11);
      expect(nov.paidDays).toBeGreaterThanOrEqual(4);
    } finally {
      if (empLeaveId) {
        await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: empLeaveId } });
        await prisma.leaveBalanceAccount.updateMany({
          where: { organizationId: orgId, employeeId: empProfileId, leaveTypeId: casual.id, leaveYear: 2026 },
          data: { consumed: { decrement: 2 }, availableBalance: { increment: 2 } },
        });
        await prisma.leaveApplication.deleteMany({ where: { id: empLeaveId } });
      }
      if (adjLedgerTxId) {
        await prisma.leaveAdjustment.deleteMany({ where: { ledgerTxId: adjLedgerTxId } });
        await prisma.leaveBalanceTransaction.deleteMany({ where: { id: adjLedgerTxId } });
        await prisma.leaveBalanceAccount.updateMany({
          where: { organizationId: orgId, employeeId: empProfileId, leaveTypeId: casual.id, leaveYear: 2026 },
          data: { adjusted: { decrement: 1 }, availableBalance: { decrement: 1 } },
        });
      }
      if (secondLeaveId) {
        await prisma.leaveApplication.deleteMany({ where: { id: secondLeaveId } });
      }
      if (secondEmpId) {
        await prisma.leaveBalanceTransaction.deleteMany({ where: { employeeId: secondEmpId } });
        await prisma.leaveBalanceAccount.deleteMany({ where: { employeeId: secondEmpId } });
        await prisma.employeeProfile.deleteMany({ where: { id: secondEmpId } });
      }
      if (secondUserId) {
        await prisma.user.deleteMany({ where: { id: secondUserId } });
      }
    }
  });
});
