import crypto from 'node:crypto';
import { AccountStatus, EmploymentStatus, LedgerTxType } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { postLedgerTransaction } from '../../src/engines/balance-ledger/ledger.service.js';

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

describe('Phase 3 Integration & Concurrency: Leave Applications, Ledger & Attachments', () => {
  it('previews, submits leave with RESERVE_ON_SUBMIT ledger, enforces attachment rules, and serves private download', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const empLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'employee@acme.local',
      password: 'ElmsDev@2026!',
    });
    expect(empLogin.status).toBe(200);
    const empToken = empLogin.body.data.accessToken as string;

    const balancesBefore = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${empToken}`);
    expect(balancesBefore.status).toBe(200);
    const casualEntry = balancesBefore.body.data.balances.find(
      (b: any) => b.leaveType.code === 'CASUAL',
    );
    const sickEntry = balancesBefore.body.data.balances.find(
      (b: any) => b.leaveType.code === 'SICK',
    );
    expect(casualEntry).toBeDefined();
    expect(sickEntry).toBeDefined();

    // 1. Live preview on Casual leave
    const previewRes = await request(app)
      .post('/api/v1/leaves/calculate-preview')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        leaveTypeId: casualEntry.leaveTypeId,
        startDate: '2026-12-14', // Monday
        endDate: '2026-12-15', // Tuesday
        startHalf: 'FULL',
        endHalf: 'FULL',
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.valid).toBe(true);
    expect(previewRes.body.data.requestedUnits).toBe(2);

    // 2. Submit without Idempotency-Key -> 400
    const missingKeyRes = await request(app)
      .post('/api/v1/leaves')
      .set('Authorization', `Bearer ${empToken}`)
      .send({
        leaveTypeId: casualEntry.leaveTypeId,
        startDate: '2026-12-14',
        endDate: '2026-12-15',
        reason: 'Family function',
      });
    expect(missingKeyRes.status).toBe(400);

    // 3. Submit Sick leave >= 3 days without attachment -> 422, then Draft -> Upload -> Submit
    const sickBlockedRes = await request(app)
      .post('/api/v1/leaves')
      .set('Authorization', `Bearer ${empToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        leaveTypeId: sickEntry.leaveTypeId,
        startDate: '2026-12-07',
        endDate: '2026-12-09', // 3 working days (threshold is 3)
        reason: 'Medical recovery',
        submitImmediately: true,
      });
    expect(sickBlockedRes.status).toBe(422);

    const draftRes = await request(app)
      .post('/api/v1/leaves')
      .set('Authorization', `Bearer ${empToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        leaveTypeId: sickEntry.leaveTypeId,
        startDate: '2026-12-07',
        endDate: '2026-12-09',
        reason: 'Medical recovery with certificate',
        submitImmediately: false,
      });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.data.status).toBe('DRAFT');
    const draftId = draftRes.body.data.id as string;

    // Magic-byte check rejects spoofed executable
    const badUpload = await request(app)
      .post(`/api/v1/leaves/${draftId}/attachments`)
      .set('Authorization', `Bearer ${empToken}`)
      .attach('file', Buffer.from('MZ_FAKE_EXE_PAYLOAD'), {
        filename: 'note.pdf',
        contentType: 'application/pdf',
      });
    expect(badUpload.status).toBe(422);

    // Valid PDF upload
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const goodUpload = await request(app)
      .post(`/api/v1/leaves/${draftId}/attachments`)
      .set('Authorization', `Bearer ${empToken}`)
      .attach('file', pdfBytes, {
        filename: 'medical-note.pdf',
        contentType: 'application/pdf',
      });
    expect(goodUpload.status).toBe(201);
    const attachmentId = goodUpload.body.data.id as string;

    // Submit draft
    const submitRes = await request(app)
      .post(`/api/v1/leaves/${draftId}/submit`)
      .set('Authorization', `Bearer ${empToken}`)
      .set('Idempotency-Key', crypto.randomUUID());
    expect(submitRes.status).toBe(200);
    expect(['SUBMITTED', 'PENDING_MANAGER_APPROVAL', 'PENDING_HR_REVIEW', 'PENDING_APPROVAL']).toContain(
      submitRes.body.data.status,
    );
    expect(submitRes.body.data.deductibleUnits).toBe(3);

    // Download private attachment
    const dlRes = await request(app)
      .get(`/api/v1/leaves/${draftId}/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${empToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-type']).toContain('application/pdf');
    expect(dlRes.body.toString('utf8')).toContain('%PDF-1.4');

    // Another employee (finance.employee@acme.local) cannot view or download Sofia's leave -> 403
    const finLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'finance.employee@acme.local',
      password: 'ElmsDev@2026!',
    });
    const finToken = finLogin.body.data.accessToken as string;
    const idorAttempt = await request(app)
      .get(`/api/v1/leaves/${draftId}`)
      .set('Authorization', `Bearer ${finToken}`);
    expect(idorAttempt.status).toBe(403);

    // Cleanup test leave + ledger tx + attachment record so seed state stays clean
    await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: draftId } });
    await prisma.leaveBalanceAccount.updateMany({
      where: {
        employeeId: balancesBefore.body.data.employeeId,
        leaveTypeId: sickEntry.leaveTypeId,
        leaveYear: 2026,
      },
      data: {
        pendingReserved: sickEntry.pendingReserved,
        availableBalance: sickEntry.availableBalance,
      },
    });
    await prisma.leaveApplication.delete({ where: { id: draftId } });
  });

  it('prevents overbooking under 5 simultaneous competing requests and handles duplicate Idempotency-Key concurrency', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'acme-enterprise' } });
    const dept = await prisma.department.findFirstOrThrow({ where: { organizationId: org.id } });
    const desig = await prisma.designation.findFirstOrThrow({ where: { organizationId: org.id } });
    const loc = await prisma.location.findFirstOrThrow({ where: { organizationId: org.id } });
    const permType = await prisma.employmentType.findFirstOrThrow({
      where: { organizationId: org.id, code: 'PERMANENT' },
    });
    const empRole = await prisma.role.findFirstOrThrow({
      where: { organizationId: org.id, code: 'EMPLOYEE' },
    });
    const policy = await prisma.leavePolicy.findFirstOrThrow({
      where: { organizationId: org.id, code: 'STANDARD' },
    });
    const casualLt = await prisma.leaveType.findFirstOrThrow({
      where: { organizationId: org.id, code: 'CASUAL' },
    });
    const workCal = await prisma.workingCalendar.findFirstOrThrow({
      where: { organizationId: org.id, isDefault: true },
    });
    const holCal = await prisma.holidayCalendar.findFirstOrThrow({
      where: { organizationId: org.id, isDefault: true, year: 2026 },
    });

    const uid = crypto.randomUUID().slice(0, 8);
    const email = `conc.${uid}@acme.local`;
    const passwordHash = await argon2.hash('ElmsDev@2026!', { type: argon2.argon2id });

    const user = await prisma.user.create({
      data: {
        organizationId: org.id,
        officialEmail: email,
        employeeCodeLogin: `CONC-${uid}`,
        passwordHash,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        userRoles: { create: { organizationId: org.id, roleId: empRole.id } },
      },
    });

    const profile = await prisma.employeeProfile.create({
      data: {
        organizationId: org.id,
        userId: user.id,
        employeeId: `CONC-${uid}`,
        legalName: 'Concurrency Tester',
        officialEmail: email,
        joiningDate: new Date('2025-01-01'),
        employmentStatus: EmploymentStatus.ACTIVE,
        employmentTypeId: permType.id,
        departmentId: dept.id,
        designationId: desig.id,
        locationId: loc.id,
        country: 'United States',
        timezone: 'America/New_York',
        workScheduleId: workCal.id,
        holidayCalendarId: holCal.id,
        leavePolicyId: policy.id,
      },
    });

    try {
      // Pick 6 future Mon-Fri non-holiday dates in 2026 (or current year)
      const baseDate = new Date('2026-12-14T00:00:00.000Z');
      const now = new Date();
      const startAnchor = now > baseDate ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 2)) : baseDate;
      const futureWeekdays: string[] = [];
      for (let offset = 0; futureWeekdays.length < 6; offset += 1) {
        const dt = new Date(startAnchor.getTime() + offset * 86_400_000);
        const dow = dt.getUTCDay();
        const iso = dt.toISOString().slice(0, 10);
        if (dow !== 0 && dow !== 6 && !iso.endsWith('-12-25') && !iso.endsWith('-01-01')) {
          futureWeekdays.push(iso);
        }
      }
      const targetYear = Number(futureWeekdays[0]!.slice(0, 4));
      const contentionDates = futureWeekdays.slice(0, 5);
      const dupDate = futureWeekdays[5]!;

      // Grant exact balance of 2.000 days
      await prisma.$transaction(async (tx) => {
        await postLedgerTransaction(tx, {
          organizationId: org.id,
          employeeId: profile.id,
          leaveTypeId: casualLt.id,
          leaveYear: targetYear,
          txType: LedgerTxType.OPENING,
          amount: 2,
          idempotencyKey: `conc-open:${profile.id}`,
          reason: 'Concurrency test opening balance',
        });
      });

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        identifier: email,
        password: 'ElmsDev@2026!',
      });
      expect(loginRes.status).toBe(200);
      const token = loginRes.body.data.accessToken as string;

      // Test A: 5 simultaneous requests competing for 2 days of balance (1 day each on different weekdays)
      const results = await Promise.all(
        contentionDates.map((d) =>
          request(app)
            .post('/api/v1/leaves')
            .set('Authorization', `Bearer ${token}`)
            .set('Idempotency-Key', crypto.randomUUID())
            .send({
              leaveTypeId: casualLt.id,
              startDate: d,
              endDate: d,
              reason: `Contention test ${d}`,
              submitImmediately: true,
            }),
        ),
      );

      const successes = results.filter((r) => r.status === 201);
      const rejections = results.filter((r) => r.status === 422);
      expect(successes).toHaveLength(2);
      expect(rejections).toHaveLength(3);

      const accountAfterContention = await prisma.leaveBalanceAccount.findUniqueOrThrow({
        where: {
          organizationId_employeeId_leaveTypeId_leaveYear: {
            organizationId: org.id,
            employeeId: profile.id,
            leaveTypeId: casualLt.id,
            leaveYear: targetYear,
          },
        },
      });
      expect(Number(accountAfterContention.availableBalance)).toBe(0);
      expect(Number(accountAfterContention.pendingReserved)).toBe(2);

      // Test B: Grant 1 more day, then fire 3 concurrent submits with identical Idempotency-Key
      await prisma.$transaction(async (tx) => {
        await postLedgerTransaction(tx, {
          organizationId: org.id,
          employeeId: profile.id,
          leaveTypeId: casualLt.id,
          leaveYear: targetYear,
          txType: LedgerTxType.ADJUSTMENT,
          amount: 1,
          idempotencyKey: `conc-adj:${profile.id}`,
          reason: 'Grant 1 day for idempotency concurrency test',
        });
      });

      const sharedKey = crypto.randomUUID();
      const dupResponses = await Promise.all([
        request(app)
          .post('/api/v1/leaves')
          .set('Authorization', `Bearer ${token}`)
          .set('Idempotency-Key', sharedKey)
          .send({
            leaveTypeId: casualLt.id,
            startDate: dupDate,
            endDate: dupDate,
            reason: 'Idempotency replay test',
            submitImmediately: true,
          }),
        request(app)
          .post('/api/v1/leaves')
          .set('Authorization', `Bearer ${token}`)
          .set('Idempotency-Key', sharedKey)
          .send({
            leaveTypeId: casualLt.id,
            startDate: dupDate,
            endDate: dupDate,
            reason: 'Idempotency replay test',
            submitImmediately: true,
          }),
        request(app)
          .post('/api/v1/leaves')
          .set('Authorization', `Bearer ${token}`)
          .set('Idempotency-Key', sharedKey)
          .send({
            leaveTypeId: casualLt.id,
            startDate: dupDate,
            endDate: dupDate,
            reason: 'Idempotency replay test',
            submitImmediately: true,
          }),
      ]);

      expect(dupResponses.every((r) => r.status === 200 || r.status === 201)).toBe(true);
      const dupIds = new Set(dupResponses.map((r) => r.body.data.id));
      expect(dupIds.size).toBe(1);

      const accountAfterDup = await prisma.leaveBalanceAccount.findUniqueOrThrow({
        where: {
          organizationId_employeeId_leaveTypeId_leaveYear: {
            organizationId: org.id,
            employeeId: profile.id,
            leaveTypeId: casualLt.id,
            leaveYear: targetYear,
          },
        },
      });
      expect(Number(accountAfterDup.availableBalance)).toBe(0);
      expect(Number(accountAfterDup.pendingReserved)).toBe(3);
    } finally {
      await prisma.leaveBalanceTransaction.deleteMany({ where: { employeeId: profile.id } });
      await prisma.leaveApplication.deleteMany({ where: { employeeId: profile.id } });
      await prisma.leaveBalanceAccount.deleteMany({ where: { employeeId: profile.id } });
      await prisma.employeeProfile.delete({ where: { id: profile.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
  });

  it('runs idempotent accrual jobs without double-crediting the same period', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hrLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'hradmin@acme.local',
      password: 'ElmsDev@2026!',
    });
    expect(hrLogin.status).toBe(200);
    const hrToken = hrLogin.body.data.accessToken as string;

    const periodKey = `TEST-${crypto.randomUUID().slice(0, 6)}`;
    const firstRun = await request(app)
      .post('/api/v1/balances/jobs/accrual')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ asOfDate: '2026-06-15', periodOverride: periodKey });
    expect(firstRun.status).toBe(200);

    const secondRun = await request(app)
      .post('/api/v1/balances/jobs/accrual')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ asOfDate: '2026-06-15', periodOverride: periodKey });
    expect(secondRun.status).toBe(200);
    expect(secondRun.body.data.creditedCount).toBe(0);

    // Cleanup test accrual transactions & restore accounts
    const testTxs = await prisma.leaveBalanceTransaction.findMany({
      where: { periodKey },
    });
    for (const tx of testTxs) {
      await prisma.leaveBalanceAccount.update({
        where: { id: tx.balanceAccountId },
        data: {
          accrued: { decrement: tx.amount },
          availableBalance: { decrement: tx.amount },
        },
      });
    }
    await prisma.leaveBalanceTransaction.deleteMany({ where: { periodKey } });
    await prisma.scheduledJob.deleteMany({ where: { periodKey } });
  });
});
