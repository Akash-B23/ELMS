import crypto from 'node:crypto';
import {
  AccountStatus,
  EmploymentStatus,
  ImportJobStatus,
  LeaveApplicationStatus,
  LedgerTxType,
} from '@prisma/client';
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
    user: res.body.data.user as { id: string; organizationId: string; employeeProfile?: { id: string } | null },
  };
}

describe('Phase 6 HTTP Middleware & Auth Contracts', () => {
  it('rejects unauthenticated access to Phase 6 adjustment, encashment, lifecycle, and import endpoints with 401', async () => {
    const endpoints: Array<{ method: 'get' | 'post'; path: string }> = [
      { method: 'get', path: '/api/v1/balances/adjustments' },
      { method: 'post', path: '/api/v1/balances/adjustments' },
      { method: 'post', path: '/api/v1/balances/jobs/year-end' },
      { method: 'get', path: '/api/v1/balances/encashments' },
      { method: 'post', path: '/api/v1/employees/00000000-0000-0000-0000-000000000001/offboard' },
      { method: 'post', path: '/api/v1/employees/00000000-0000-0000-0000-000000000001/rehire' },
      { method: 'post', path: '/api/v1/imports/preview' },
      { method: 'post', path: '/api/v1/imports/confirm' },
    ];

    for (const ep of endpoints) {
      const res = await request(app)[ep.method](ep.path).send({});
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });
});

describe('Phase 6 Integration Tests: Adjustments, Encashment, Carry-Forward, Lifecycle & Bulk Imports', () => {
  it('supports HR balance adjustments + reversals with mandatory audit trail, encashment approval & payroll CSV export, and RBAC enforcement', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const emp = await loginAs('employee@acme.local');

    const empBalRes = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empBalRes.status).toBe(200);
    const annual = empBalRes.body.data.balances.find((b: any) => b.leaveType.code === 'ANNUAL');
    expect(annual).toBeDefined();
    const initialAvail = annual.availableBalance as number;
    const empProfileId = emp.user.employeeProfile!.id;

    // 1. Employee cannot post HR balance adjustment -> 403
    const forbiddenAdj = await request(app)
      .post('/api/v1/balances/adjustments')
      .set('Authorization', `Bearer ${emp.token}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        employeeId: empProfileId,
        leaveTypeId: annual.leaveTypeId,
        leaveYear: 2026,
        adjustmentType: 'CREDIT',
        amount: 2,
        reason: 'Unauthorized self credit attempt',
      });
    expect(forbiddenAdj.status).toBe(403);

    let adjLedgerTxId: string | null = null;
    let revLedgerTxId: string | null = null;
    let encashReqId: string | null = null;

    try {
      // 2. HR posts CREDIT adjustment
      const adjKey = crypto.randomUUID();
      const adjRes = await request(app)
        .post('/api/v1/balances/adjustments')
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', adjKey)
        .send({
          employeeId: empProfileId,
          leaveTypeId: annual.leaveTypeId,
          leaveYear: 2026,
          adjustmentType: 'CREDIT',
          amount: 2.5,
          reason: 'Phase 6 integration compensatory credit',
        });
      expect(adjRes.status).toBe(201);
      expect(adjRes.body.data.amount).toBe(2.5);
      adjLedgerTxId = adjRes.body.data.ledgerTxId as string;

      // Replay with same Idempotency-Key -> 200 replayed
      const replayRes = await request(app)
        .post('/api/v1/balances/adjustments')
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', adjKey)
        .send({
          employeeId: empProfileId,
          leaveTypeId: annual.leaveTypeId,
          leaveYear: 2026,
          adjustmentType: 'CREDIT',
          amount: 2.5,
          reason: 'Phase 6 integration compensatory credit',
        });
      expect(replayRes.status).toBe(200);
      expect(replayRes.body.data.replayed).toBe(true);

      // 3. HR reverses that adjustment via REVERSAL
      const revRes = await request(app)
        .post('/api/v1/balances/adjustments')
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          employeeId: empProfileId,
          leaveTypeId: annual.leaveTypeId,
          leaveYear: 2026,
          adjustmentType: 'REVERSAL',
          reversedTransactionId: adjLedgerTxId,
          reason: 'Reversing Phase 6 test credit',
        });
      expect(revRes.status).toBe(201);
      revLedgerTxId = revRes.body.data.ledgerTxId as string;
      expect(revRes.body.data.ledgerTx.txType).toBe(LedgerTxType.REVERSAL);

      const balAfterRev = await request(app)
        .get('/api/v1/balances/me?year=2026')
        .set('Authorization', `Bearer ${emp.token}`);
      const annualAfterRev = balAfterRev.body.data.balances.find((b: any) => b.leaveType.code === 'ANNUAL');
      expect(annualAfterRev.availableBalance).toBe(initialAvail);

      // 4. Year-end Carry-Forward Preview (non-mutating)
      const cfPreviewRes = await request(app)
        .post('/api/v1/balances/jobs/year-end')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ fromLeaveYear: 2026, mode: 'PREVIEW' });
      expect(cfPreviewRes.status).toBe(200);
      expect(cfPreviewRes.body.data.mode).toBe('PREVIEW');
      expect(cfPreviewRes.body.data.items.length).toBeGreaterThan(0);

      // 5. Encashment Request -> HR Approve -> Payroll Export CSV
      const encCreateRes = await request(app)
        .post('/api/v1/balances/encashments')
        .set('Authorization', `Bearer ${emp.token}`)
        .send({
          leaveTypeId: annual.leaveTypeId,
          leaveYear: 2026,
          daysRequested: 1,
          reason: 'Phase 6 encashment test',
        });
      expect(encCreateRes.status).toBe(201);
      encashReqId = encCreateRes.body.data.id as string;

      const encApproveRes = await request(app)
        .post(`/api/v1/balances/encashments/${encashReqId}/approve`)
        .set('Authorization', `Bearer ${hr.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ comment: 'Approved for payroll' });
      expect(encApproveRes.status).toBe(200);
      expect(encApproveRes.body.data.status).toBe('APPROVED');

      const exportRes = await request(app)
        .get('/api/v1/balances/encashments/export?markExported=true&payrollBatchRef=TEST-PAY-01')
        .set('Authorization', `Bearer ${hr.token}`);
      expect(exportRes.status).toBe(200);
      expect(exportRes.text).toContain('EMP-0004');
      expect(exportRes.text).toContain('TEST-PAY-01');
    } finally {
      if (encashReqId) {
        const reqRow = await prisma.leaveEncashmentRequest.findUnique({ where: { id: encashReqId } });
        await prisma.leaveEncashmentRequest.deleteMany({ where: { id: encashReqId } });
        if (reqRow?.ledgerTxId) {
          await prisma.leaveBalanceTransaction.deleteMany({ where: { id: reqRow.ledgerTxId } });
          await prisma.leaveBalanceAccount.updateMany({
            where: {
              organizationId: hr.user.organizationId,
              employeeId: empProfileId,
              leaveTypeId: annual.leaveTypeId,
              leaveYear: 2026,
            },
            data: { encashed: { decrement: 1 }, availableBalance: { increment: 1 } },
          });
        }
      }
      await prisma.leaveAdjustment.deleteMany({
        where: { ledgerTxId: { in: [adjLedgerTxId, revLedgerTxId].filter((x): x is string => Boolean(x)) } },
      });
      if (revLedgerTxId) await prisma.leaveBalanceTransaction.deleteMany({ where: { id: revLedgerTxId } });
      if (adjLedgerTxId) await prisma.leaveBalanceTransaction.deleteMany({ where: { id: adjLedgerTxId } });
    }
  });

  it('executes full Employee Lifecycle (Onboard -> Transfer -> Offboard blocking post-LWD leave -> Scheduled Deactivate -> Rehire preserving history)', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const orgId = hr.user.organizationId;

    const [depts, desigs, locs, empTypes, policies, leaveTypes] = await Promise.all([
      prisma.department.findMany({ where: { organizationId: orgId } }),
      prisma.designation.findMany({ where: { organizationId: orgId } }),
      prisma.location.findMany({ where: { organizationId: orgId } }),
      prisma.employmentType.findMany({ where: { organizationId: orgId } }),
      prisma.leavePolicy.findFirst({ where: { organizationId: orgId, code: 'STANDARD' } }),
      prisma.leaveType.findFirst({ where: { organizationId: orgId, code: 'CASUAL' } }),
    ]);

    const engDept = depts.find((d) => d.code === 'ENG')!;
    const opsDept = depts.find((d) => d.code === 'OPS')!;
    const sweDesig = desigs.find((d) => d.code === 'SWE')!;
    const hqLoc = locs[0]!;
    const permType = empTypes.find((e) => e.code === 'PERMANENT')!;

    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const empCode = `EMP-LC-${suffix}`;
    const email = `lifecycle.${suffix.toLowerCase()}@acme.local`;

    let createdProfileId: string | null = null;
    let createdUserId: string | null = null;

    try {
      // 1. Onboard with prorated balances initialized
      const onboardRes = await request(app)
        .post('/api/v1/employees')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          employeeId: empCode,
          legalName: 'Taylor Lifecycle',
          officialEmail: email,
          joiningDate: '2026-07-01',
          employmentStatus: 'ACTIVE',
          employmentTypeId: permType.id,
          departmentId: engDept.id,
          designationId: sweDesig.id,
          locationId: hqLoc.id,
          country: 'United States',
          timezone: 'America/New_York',
          leavePolicyId: policies!.id,
          initializeBalances: true,
        });
      expect(onboardRes.status).toBe(201);
      createdProfileId = onboardRes.body.data.employee.id as string;
      createdUserId = onboardRes.body.data.employee.userId as string;
      expect(onboardRes.body.data.initializedBalances.initialized.length).toBeGreaterThan(0);

      // Activate account so we can login as the new employee
      const activateToken = onboardRes.body.data.devActivationToken as string;
      const actRes = await request(app).post('/api/v1/auth/activate').send({
        token: activateToken,
        password: 'ElmsDev@2026!',
      });
      expect(actRes.status).toBe(200);
      const lcUser = await loginAs(email);

      // 2. Transfer to OPS department
      const transferRes = await request(app)
        .post(`/api/v1/employees/${createdProfileId}/transfer`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          effectiveDate: '2026-08-01',
          departmentId: opsDept.id,
          reason: 'Transferring to Operations',
        });
      expect(transferRes.status).toBe(200);
      expect(transferRes.body.data.department.id).toBe(opsDept.id);

      // 3. Employee submits a future leave for 2026-12-28 -> 2026-12-29
      const futureLeaveRes = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${lcUser.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: leaveTypes!.id,
          startDate: '2026-12-28',
          endDate: '2026-12-29',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Holiday break before offboarding',
          submitImmediately: true,
        });
      expect(futureLeaveRes.status).toBe(201);
      const futureLeaveId = futureLeaveRes.body.data.id as string;

      // 4. Offboard with future LWD 2026-12-15 -> cancels post-LWD leave, sets NOTICE, schedules deactivation
      const offboardRes = await request(app)
        .post(`/api/v1/employees/${createdProfileId}/offboard`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          lastWorkingDate: '2026-12-15',
          terminationType: 'RESIGNED',
          futureLeaveAction: 'CANCEL_ALL',
          deactivateAuthImmediately: false,
          reason: 'Resignation accepted',
        });
      expect(offboardRes.status).toBe(200);
      expect(offboardRes.body.data.cancelledLeaveIds).toContain(futureLeaveId);
      expect(offboardRes.body.data.employee.employmentStatus).toBe(EmploymentStatus.NOTICE);

      const cancelledLeave = await prisma.leaveApplication.findUnique({ where: { id: futureLeaveId } });
      expect(cancelledLeave?.status).toBe(LeaveApplicationStatus.CANCELLED);

      // Post-LWD leave is strictly blocked
      const postLwdAttempt = await request(app)
        .post('/api/v1/leaves')
        .set('Authorization', `Bearer ${lcUser.token}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({
          leaveTypeId: leaveTypes!.id,
          startDate: '2026-12-17',
          endDate: '2026-12-18',
          startHalf: 'FULL',
          endHalf: 'FULL',
          reason: 'Attempt past LWD',
          submitImmediately: true,
        });
      expect(postLwdAttempt.status).toBe(422);

      // 5. Run scheduled deactivation job with asOfTime past 2026-12-15 -> deactivates user & revokes sessions
      const deactRes = await request(app)
        .post('/api/v1/employees/jobs/offboard-deactivate')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ asOfTime: '2026-12-16T12:00:00Z' });
      expect(deactRes.status).toBe(200);
      expect(deactRes.body.data.deactivatedCount).toBeGreaterThanOrEqual(1);

      const userAfterDeact = await prisma.user.findUnique({ where: { id: createdUserId } });
      expect(userAfterDeact?.status).toBe(AccountStatus.DEACTIVATED);

      // 6. Rehire employee -> preserves prior history and prior leave record!
      const rehireRes = await request(app)
        .post(`/api/v1/employees/${createdProfileId}/rehire`)
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          rehireDate: '2026-12-20',
          employmentStatus: 'ACTIVE',
          employmentTypeId: permType.id,
          departmentId: engDept.id,
          designationId: sweDesig.id,
          locationId: hqLoc.id,
          leavePolicyId: policies!.id,
          initializeBalances: true,
          sendInvite: false,
          reason: 'Rehired into Engineering',
        });
      expect(rehireRes.status).toBe(200);
      expect(rehireRes.body.data.employee.employmentEpisode).toBe(2);

      const historyRes = await request(app)
        .get(`/api/v1/employees/${createdProfileId}/history`)
        .set('Authorization', `Bearer ${hr.token}`);
      expect(historyRes.status).toBe(200);
      const changeTypes = historyRes.body.data.map((h: any) => h.changeType);
      expect(changeTypes).toEqual(
        expect.arrayContaining(['ONBOARDED', 'TRANSFERRED', 'OFFBOARDED', 'AUTH_DEACTIVATED', 'REHIRED']),
      );
      const priorLeaveStillExists = await prisma.leaveApplication.findUnique({ where: { id: futureLeaveId } });
      expect(priorLeaveStillExists).not.toBeNull();
    } finally {
      if (createdProfileId) {
        await prisma.emailLog.deleteMany({ where: { organizationId: orgId, recipientEmail: email } });
        if (createdUserId) {
          await prisma.notification.deleteMany({ where: { organizationId: orgId, userId: createdUserId } });
        }
        await prisma.leaveBalanceTransaction.deleteMany({ where: { employeeId: createdProfileId } });
        await prisma.leaveBalanceAccount.deleteMany({ where: { employeeId: createdProfileId } });
        await prisma.leaveApplication.deleteMany({ where: { employeeId: createdProfileId } });
        await prisma.employeeProfile.deleteMany({ where: { id: createdProfileId } });
      }
      if (createdUserId) {
        await prisma.user.deleteMany({ where: { id: createdUserId } });
      }
    }
  });

  it('handles Bulk CSV Import preview, duplicate detection, partial valid/invalid confirmation, and downloadable error CSV', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hr = await loginAs('hradmin@acme.local');
    const orgId = hr.user.organizationId;
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const validEmpCode = `EMP-IMP-${suffix}`;
    const validEmail = `imported.${suffix.toLowerCase()}@acme.local`;

    const csv = [
      'employeeId,legalName,officialEmail,joiningDate,departmentCode,designationCode,locationCode,employmentTypeCode,country,timezone,leavePolicyCode',
      `${validEmpCode},Imported Valid,${validEmail},2026-06-01,ENG,SWE,NYC-HQ,PERMANENT,United States,America/New_York,STANDARD`,
      `${validEmpCode},Duplicate Row,${validEmail},2026-06-01,ENG,SWE,NYC-HQ,PERMANENT,United States,America/New_York,STANDARD`,
      `EMP-BAD-${suffix},Invalid Dept,bad.${suffix.toLowerCase()}@acme.local,2026-06-01,NO_SUCH_DEPT,SWE,NYC-HQ,PERMANENT,United States,America/New_York,STANDARD`,
    ].join('\n');

    let importJobId: string | null = null;
    try {
      const previewRes = await request(app)
        .post('/api/v1/imports/preview')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({
          importType: 'EMPLOYEES',
          fileName: 'batch.csv',
          csvContent: csv,
        });
      expect(previewRes.status).toBe(201);
      importJobId = previewRes.body.data.job.id as string;
      expect(previewRes.body.data.job.totalRows).toBe(3);
      expect(previewRes.body.data.job.validRows).toBe(1);
      expect(previewRes.body.data.job.failedRows).toBe(2);
      expect(previewRes.body.data.job.duplicateRows).toBe(1);

      const errCsvRes = await request(app)
        .get(`/api/v1/imports/${importJobId}/errors?format=csv`)
        .set('Authorization', `Bearer ${hr.token}`);
      expect(errCsvRes.status).toBe(200);
      expect(errCsvRes.headers['content-type']).toContain('text/csv');
      expect(errCsvRes.text).toContain('NO_SUCH_DEPT');

      const confirmRes = await request(app)
        .post('/api/v1/imports/confirm')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ jobId: importJobId });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.committedRows).toBe(1);
      expect(confirmRes.body.data.job.status).toBe(ImportJobStatus.PARTIALLY_COMPLETED);

      // Re-confirming returns 409 Conflict
      const secondConfirm = await request(app)
        .post('/api/v1/imports/confirm')
        .set('Authorization', `Bearer ${hr.token}`)
        .send({ jobId: importJobId });
      expect(secondConfirm.status).toBe(409);

      const importedEmp = await prisma.employeeProfile.findFirst({
        where: { organizationId: orgId, employeeId: validEmpCode },
      });
      expect(importedEmp).not.toBeNull();
    } finally {
      const importedEmp = await prisma.employeeProfile.findFirst({
        where: { organizationId: orgId, employeeId: validEmpCode },
      });
      if (importedEmp) {
        await prisma.leaveBalanceTransaction.deleteMany({ where: { employeeId: importedEmp.id } });
        await prisma.leaveBalanceAccount.deleteMany({ where: { employeeId: importedEmp.id } });
        await prisma.employeeProfile.deleteMany({ where: { id: importedEmp.id } });
        await prisma.user.deleteMany({ where: { id: importedEmp.userId } });
      }
      if (importJobId) {
        await prisma.importJob.deleteMany({ where: { id: importJobId } });
      }
    }
  });
});
