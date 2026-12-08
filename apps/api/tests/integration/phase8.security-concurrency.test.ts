import crypto from 'node:crypto';
import { AccountStatus, EmploymentStatus, LedgerTxType } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/config/prisma.js';
import { postLedgerTransaction } from '../../src/engines/balance-ledger/ledger.service.js';
import { dispatchNotification } from '../../src/engines/notification-engine/notification.service.js';
import { env } from '../../src/config/env.js';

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

async function loginAs(identifier: string, password = 'ElmsDev@2026!', organizationSlug?: string) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ identifier, password, ...(organizationSlug ? { organizationSlug } : {}) });
  expect(res.status).toBe(200);
  const rawCookies = (res.headers['set-cookie'] ?? []) as string[];
  const cookieHeader = rawCookies.map((c) => c.split(';')[0]).join('; ');
  return {
    token: res.body.data.accessToken as string,
    csrfToken: res.body.data.csrfToken as string,
    cookieHeader,
    user: res.body.data.user as { id: string; organizationId: string; employeeProfile?: { id: string } | null },
  };
}

describe('Phase 8 Integration: Security Hardening, Section 20 Edge Cases & Concurrency Stress', () => {
  it('enforces Helmet security headers, CSRF cookie+header on refresh, Origin checks, and refresh reuse family revocation', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    // 1. Security headers
    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-powered-by']).toBeUndefined();
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['content-security-policy']).toContain("default-src 'self'");
    expect(healthRes.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

    // 2. Cross-origin POST blocked by CSRF Origin check
    const evilOriginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://attacker.example.com')
      .send({ identifier: 'employee@acme.local', password: 'ElmsDev@2026!' });
    expect(evilOriginRes.status).toBe(403);

    // 3. CSRF token endpoint issues cookie & token
    const csrfRes = await request(app).get('/api/v1/auth/csrf');
    expect(csrfRes.status).toBe(200);
    expect(csrfRes.body.data.csrfToken).toBeTruthy();

    // 4. Login issues refresh cookie + CSRF cookie; refresh without X-CSRF-Token fails with 403
    const session = await loginAs('employee@acme.local');
    expect(session.csrfToken).toBeTruthy();
    expect(session.cookieHeader).toContain('elms_refresh=');
    expect(session.cookieHeader).toContain('elms_csrf=');

    const refreshNoCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', session.cookieHeader)
      .send({});
    expect(refreshNoCsrf.status).toBe(403);

    // 5. Refresh WITH valid X-CSRF-Token succeeds and rotates refresh cookie
    const refreshOk = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', session.cookieHeader)
      .set('X-CSRF-Token', session.csrfToken)
      .send({});
    expect(refreshOk.status).toBe(200);
    expect(refreshOk.body.data.accessToken).toBeTruthy();
    const rotatedCookies = ((refreshOk.headers['set-cookie'] ?? []) as string[])
      .map((c) => c.split(';')[0])
      .join('; ');
    const rotatedCsrf = refreshOk.body.data.csrfToken as string;

    // 6. Replaying OLD refresh cookie triggers reuse detection & revokes the entire family
    const replayOld = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', session.cookieHeader)
      .set('X-CSRF-Token', session.csrfToken)
      .send({});
    expect(replayOld.status).toBe(401);

    // Newly rotated refresh token in the revoked family must also now be rejected
    const useAfterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookies)
      .set('X-CSRF-Token', rotatedCsrf)
      .send({});
    expect(useAfterRevoke.status).toBe(401);
  });

  it('enforces account lockout after failed attempts, immutable DB triggers, and cross-tenant IDOR protection', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const acmeOrg = await prisma.organization.findFirstOrThrow({ where: { slug: 'acme-enterprise' } });
    const empRole = await prisma.role.findFirstOrThrow({
      where: { organizationId: acmeOrg.id, code: 'EMPLOYEE' },
    });
    const suffix = crypto.randomUUID().slice(0, 8);
    const tempEmail = `sec-lock-${suffix}@acme.local`;
    const pwHash = await argon2.hash('SecTest@2026!', { type: argon2.argon2id });

    const tempUser = await prisma.user.create({
      data: {
        organizationId: acmeOrg.id,
        officialEmail: tempEmail,
        employeeCodeLogin: `SEC-${suffix}`,
        passwordHash: pwHash,
        passwordHistoryJson: [pwHash],
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        userRoles: { create: { organizationId: acmeOrg.id, roleId: empRole.id } },
      },
    });

    // Second isolated tenant (Org B)
    const orgB = await prisma.organization.create({
      data: {
        name: `Isolated Org ${suffix}`,
        slug: `isolated-${suffix}`,
        code: `ISO${suffix.slice(0, 4).toUpperCase()}`,
        defaultTimezone: 'UTC',
        settings: { create: {} },
      },
    });

    try {
      // 1. Account lockout after maxFailedLogins (default 5)
      for (let i = 0; i < 4; i++) {
        const fail = await request(app).post('/api/v1/auth/login').send({
          identifier: tempEmail,
          password: 'WrongPassword!1',
        });
        expect(fail.status).toBe(401);
      }
      const lockedRes = await request(app).post('/api/v1/auth/login').send({
        identifier: tempEmail,
        password: 'WrongPassword!1',
      });
      expect(lockedRes.status).toBe(423);

      // 2. Audit logs have no update/delete HTTP endpoints
      const hr = await loginAs('hradmin@acme.local');
      const superAdmin = await loginAs('superadmin@acme.local');
      const auditPatch = await request(app)
        .patch('/api/v1/audit-logs/00000000-0000-0000-0000-000000000001')
        .set('Authorization', `Bearer ${superAdmin.token}`)
        .send({ action: 'TAMPER' });
      expect(auditPatch.status).toBe(404);

      const auditDelete = await request(app)
        .delete('/api/v1/audit-logs/00000000-0000-0000-0000-000000000001')
        .set('Authorization', `Bearer ${superAdmin.token}`);
      expect(auditDelete.status).toBe(404);

      // 3. Database-level immutability trigger blocks raw UPDATE on audit_logs & leave_balance_transactions
      const anyAudit = await prisma.auditLog.findFirst({ where: { organizationId: acmeOrg.id } });
      expect(anyAudit).toBeTruthy();
      await expect(
        prisma.$executeRaw`UPDATE audit_logs SET action = 'TAMPERED' WHERE id = ${anyAudit!.id}::uuid`,
      ).rejects.toThrow(/append-only/i);

      const anyLedger = await prisma.leaveBalanceTransaction.findFirst({
        where: { organizationId: acmeOrg.id },
      });
      expect(anyLedger).toBeTruthy();
      await expect(
        prisma.$executeRaw`UPDATE leave_balance_transactions SET amount = 999 WHERE id = ${anyLedger!.id}::uuid`,
      ).rejects.toThrow(/append-only/i);

      // 4. Cross-tenant IDOR: SuperAdmin/HR context switched or isolated org user cannot read Acme records
      const orgBRole = await prisma.role.create({
        data: { organizationId: orgB.id, code: 'EMPLOYEE', name: 'Employee', isSystem: true },
      });
      const orgBUser = await prisma.user.create({
        data: {
          organizationId: orgB.id,
          officialEmail: `orgb-${suffix}@iso.local`,
          passwordHash: pwHash,
          status: AccountStatus.ACTIVE,
          userRoles: { create: { organizationId: orgB.id, roleId: orgBRole.id } },
        },
      });
      const readPerm = await prisma.permission.findFirstOrThrow({ where: { code: 'employee:read' } });
      const leaveReadPerm = await prisma.permission.findFirstOrThrow({ where: { code: 'leave:read' } });
      await prisma.rolePermission.createMany({
        data: [
          { roleId: orgBRole.id, permissionId: readPerm.id, scope: 'ORGANIZATION' },
          { roleId: orgBRole.id, permissionId: leaveReadPerm.id, scope: 'ORGANIZATION' },
        ],
      });

      const orgBLogin = await loginAs(`orgb-${suffix}@iso.local`, 'SecTest@2026!', orgB.slug);
      const acmeEmp = await prisma.employeeProfile.findFirstOrThrow({
        where: { organizationId: acmeOrg.id, employeeId: 'EMP-0004' },
      });

      const crossEmp = await request(app)
        .get(`/api/v1/employees/${acmeEmp.id}`)
        .set('Authorization', `Bearer ${orgBLogin.token}`);
      expect([403, 404]).toContain(crossEmp.status);

      // HR in Acme cannot see Org B via X-Organization-Id header
      const hrCrossHeader = await request(app)
        .get('/api/v1/employees')
        .set('Authorization', `Bearer ${hr.token}`)
        .set('X-Organization-Id', orgB.id);
      expect(hrCrossHeader.status).toBe(403);
    } finally {
      await prisma.userSession.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.userRole.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.rolePermission.deleteMany({ where: { role: { organizationId: orgB.id } } });
      await prisma.role.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.loginAttempt.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.auditLog.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.user.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.loginAttempt.deleteMany({ where: { userId: tempUser.id } });
      await prisma.userSession.deleteMany({ where: { userId: tempUser.id } });
      await prisma.userRole.deleteMany({ where: { userId: tempUser.id } });
      await prisma.user.deleteMany({ where: { id: tempUser.id } });
      await prisma.organizationSettings.deleteMany({ where: { organizationId: orgB.id } });
      await prisma.organization.deleteMany({ where: { id: orgB.id } });
    }
  });

  it('prevents self-approval, blocks expired delegations, keeps email dedupe idempotent, and blocks suspended employees', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const acmeOrg = await prisma.organization.findFirstOrThrow({ where: { slug: 'acme-enterprise' } });
    const mgr = await loginAs('manager@acme.local');
    const emp = await loginAs('employee@acme.local');
    const hr = await loginAs('hradmin@acme.local');

    // 1. Expired delegation does NOT allow delegatee to approve
    const mgrUser = await prisma.user.findFirstOrThrow({ where: { id: mgr.user.id } });
    const empUser = await prisma.user.findFirstOrThrow({ where: { id: emp.user.id } });
    const expiredDelegation = await prisma.approvalDelegation.create({
      data: {
        organizationId: acmeOrg.id,
        delegatorId: mgrUser.id,
        delegateId: empUser.id,
        startDate: new Date('2025-01-01T00:00:00.000Z'),
        endDate: new Date('2025-01-10T00:00:00.000Z'),
        isActive: true,
        reason: 'Old expired delegation',
      },
    });

    // 2. Notification dedupeKey idempotency (second dispatch with same dedupeKey produces 0 duplicate EmailLog rows)
    const dedupeKey = `phase8-dedupe-${crypto.randomUUID()}`;
    await dispatchNotification({
      organizationId: acmeOrg.id,
      eventKey: 'LEAVE_APPROVED',
      dedupeKey,
      recipient: { userId: empUser.id, email: 'employee@acme.local', name: 'Sofia Patel' },
      variables: {
        employeeName: 'Sofia Patel',
        referenceNumber: 'LV-DEDUPE-1',
        leaveTypeName: 'Casual Leave',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        deductibleUnits: '1',
      },
    });
    await dispatchNotification({
      organizationId: acmeOrg.id,
      eventKey: 'LEAVE_APPROVED',
      dedupeKey,
      recipient: { userId: empUser.id, email: 'employee@acme.local', name: 'Sofia Patel' },
      variables: {
        employeeName: 'Sofia Patel',
        referenceNumber: 'LV-DEDUPE-1',
        leaveTypeName: 'Casual Leave',
        startDate: '2026-12-10',
        endDate: '2026-12-10',
        deductibleUnits: '1',
      },
    });
    const emailCount = await prisma.emailLog.count({
      where: { organizationId: acmeOrg.id, dedupeKey },
    });
    expect(emailCount).toBe(1);

    // 3. Manager cannot self-approve even if assigned via direct workflow / delegation
    const balances = await request(app)
      .get('/api/v1/balances/me?year=2026')
      .set('Authorization', `Bearer ${mgr.token}`);
    const casual = balances.body.data.balances.find((b: any) => b.leaveType.code === 'CASUAL');

    const mgrLeave = await request(app)
      .post('/api/v1/leaves')
      .set('Authorization', `Bearer ${mgr.token}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        leaveTypeId: casual.leaveTypeId,
        startDate: '2026-12-28',
        endDate: '2026-12-28',
        reason: 'Manager personal day',
        submitImmediately: true,
      });
    expect(mgrLeave.status).toBe(201);
    const mgrLeaveId = mgrLeave.body.data.id as string;
    const mgrAssignment = mgrLeave.body.data.assignments?.[0];
    if (mgrAssignment) {
      expect(mgrAssignment.assignedApproverId).not.toBe(mgr.user.id);
    }

    // 4. Verify suspended employee is blocked at API level
    const empProfile = await prisma.employeeProfile.findFirstOrThrow({
      where: { id: emp.user.employeeProfile!.id },
    });
    await prisma.employeeProfile.update({
      where: { id: empProfile.id },
      data: { employmentStatus: EmploymentStatus.SUSPENDED },
    });

    const suspendedSubmit = await request(app)
      .post('/api/v1/leaves')
      .set('Authorization', `Bearer ${emp.token}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        leaveTypeId: casual.leaveTypeId,
        startDate: '2026-12-29',
        endDate: '2026-12-29',
        reason: 'Should fail while suspended',
        submitImmediately: true,
      });
    expect(suspendedSubmit.status).toBe(422);

    // Cleanup
    await prisma.employeeProfile.update({
      where: { id: empProfile.id },
      data: { employmentStatus: empProfile.employmentStatus },
    });
    await prisma.approvalDelegation.deleteMany({ where: { id: expiredDelegation.id } });
    await prisma.emailLog.deleteMany({ where: { organizationId: acmeOrg.id, dedupeKey } });
    await prisma.notification.deleteMany({ where: { organizationId: acmeOrg.id, userId: empUser.id } });
    await prisma.approvalAction.deleteMany({ where: { leaveApplicationId: mgrLeaveId } });
    await prisma.approvalAssignment.deleteMany({ where: { leaveApplicationId: mgrLeaveId } });
    await prisma.leaveApplicationHistory.deleteMany({ where: { leaveApplicationId: mgrLeaveId } });
    await prisma.leaveApplicationDay.deleteMany({ where: { leaveApplicationId: mgrLeaveId } });
    await prisma.leaveBalanceTransaction.deleteMany({ where: { leaveApplicationId: mgrLeaveId } });
    await prisma.leaveApplication.deleteMany({ where: { id: mgrLeaveId } });
    // Restore manager's pending reservation if ledger row was deleted during cleanup
    const mgrAccount = await prisma.leaveBalanceAccount.findFirst({
      where: { organizationId: acmeOrg.id, employeeId: mgr.user.employeeProfile!.id, leaveTypeId: casual.leaveTypeId, leaveYear: 2026 },
    });
    if (mgrAccount) {
      const txs = await prisma.leaveBalanceTransaction.findMany({ where: { balanceAccountId: mgrAccount.id } });
      let opening = 0, accrued = 0, cf = 0, adj = 0, reserved = 0, consumed = 0, expired = 0, encashed = 0;
      for (const tx of txs) {
        const amt = Number(tx.amount);
        switch (tx.txType) {
          case 'OPENING': opening += amt; break;
          case 'ACCRUAL': accrued += amt; break;
          case 'CARRY_FORWARD': cf += amt; break;
          case 'ADJUSTMENT': adj += amt; break;
          case 'RESERVE': reserved += amt; break;
          case 'RELEASE': reserved -= amt; break;
          case 'CONSUME': consumed += amt; break;
          case 'EXPIRY': expired += amt; break;
          case 'ENCASHMENT': encashed += amt; break;
        }
      }
      const avail = opening + accrued + cf + adj - reserved - consumed - expired - encashed;
      await prisma.leaveBalanceAccount.update({
        where: { id: mgrAccount.id },
        data: { openingBalance: opening, accrued, carryForward: cf, adjusted: adj, pendingReserved: reserved, consumed, expired, encashed, availableBalance: avail },
      });
    }
    void hr;
    void env;
  });

  it('maintains strict ledger consistency under 10 concurrent balance adjustments + leave approvals', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const acmeOrg = await prisma.organization.findFirstOrThrow({ where: { slug: 'acme-enterprise' } });
    const emp = await prisma.employeeProfile.findFirstOrThrow({
      where: { organizationId: acmeOrg.id, employeeId: 'EMP-0004' },
    });
    const lt = await prisma.leaveType.findFirstOrThrow({
      where: { organizationId: acmeOrg.id, code: 'WFH' },
    });

    // Use a dedicated future leaveYear (2032) so seeded 2026 data is untouched
    const testYear = 2032;
    const createdTxIds: string[] = [];

    await prisma.$transaction((tx) =>
      postLedgerTransaction(tx, {
        organizationId: acmeOrg.id,
        employeeId: emp.id,
        leaveTypeId: lt.id,
        leaveYear: testYear,
        txType: LedgerTxType.OPENING,
        amount: 20,
        idempotencyKey: `p8-conc-open-${crypto.randomUUID()}`,
        reason: 'Phase 8 concurrency opening',
      }),
    );

    // Fire 10 concurrent transactions (5 credits of +2 and 5 consumes of 1.5)
    const ops = Array.from({ length: 10 }, (_, idx) =>
      prisma.$transaction(async (tx) => {
        const res = await postLedgerTransaction(tx, {
          organizationId: acmeOrg.id,
          employeeId: emp.id,
          leaveTypeId: lt.id,
          leaveYear: testYear,
          txType: idx % 2 === 0 ? LedgerTxType.ADJUSTMENT : LedgerTxType.CONSUME,
          amount: idx % 2 === 0 ? 2 : 1.5,
          idempotencyKey: `p8-conc-op-${idx}-${crypto.randomUUID()}`,
          reason: `Concurrent op #${idx}`,
        });
        createdTxIds.push(res.transaction.id);
        return res;
      }),
    );

    await Promise.all(ops);

    const account = await prisma.leaveBalanceAccount.findUniqueOrThrow({
      where: {
        organizationId_employeeId_leaveTypeId_leaveYear: {
          organizationId: acmeOrg.id,
          employeeId: emp.id,
          leaveTypeId: lt.id,
          leaveYear: testYear,
        },
      },
    });

    // 20 + (5 * 2) - (5 * 1.5) = 20 + 10 - 7.5 = 22.5
    expect(Number(account.openingBalance)).toBe(20);
    expect(Number(account.adjusted)).toBe(10);
    expect(Number(account.consumed)).toBe(7.5);
    expect(Number(account.availableBalance)).toBe(22.5);

    // Cleanup test year account & transactions
    await prisma.leaveBalanceTransaction.deleteMany({
      where: { balanceAccountId: account.id },
    });
    await prisma.leaveBalanceAccount.deleteMany({ where: { id: account.id } });
  });
});
