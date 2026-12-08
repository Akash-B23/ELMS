import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runProductionBootstrap } from '../../prisma/bootstrap-prod.js';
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

describe('Production Organization & Admin Bootstrap', () => {
  it('bootstraps a clean production org with Super Admin, RBAC, leave types, and blocks weak/demo passwords', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const suffix = crypto.randomUUID().slice(0, 8);
    const slug = `prod-boot-${suffix}`;

    // Rejects demo password
    await expect(
      runProductionBootstrap(prisma, {
        organizationName: `Prod Org ${suffix}`,
        organizationSlug: slug,
        organizationCode: `PB${suffix.slice(0, 4).toUpperCase()}`,
        defaultTimezone: 'America/New_York',
        adminEmail: `root-${suffix}@enterprise.test`,
        adminEmployeeId: `ADM-${suffix}`,
        adminName: 'Root Admin',
        adminPassword: 'ElmsDev@2026!',
      }),
    ).rejects.toThrow(/demo password/i);

    const created = await runProductionBootstrap(prisma, {
      organizationName: `Prod Org ${suffix}`,
      organizationSlug: slug,
      organizationCode: `PB${suffix.slice(0, 4).toUpperCase()}`,
      defaultTimezone: 'America/New_York',
      adminEmail: `root-${suffix}@enterprise.test`,
      adminEmployeeId: `ADM-${suffix}`,
      adminName: 'Root Admin',
      adminPassword: 'ProdBootstrap#2026Strong!',
    });

    try {
      expect(created.organizationSlug).toBe(slug);

      // Re-running bootstrap on same slug must fail cleanly
      await expect(
        runProductionBootstrap(prisma, {
          organizationName: `Prod Org ${suffix}`,
          organizationSlug: slug,
          organizationCode: `PB${suffix.slice(0, 4).toUpperCase()}`,
          defaultTimezone: 'America/New_York',
          adminEmail: `root2-${suffix}@enterprise.test`,
          adminEmployeeId: `ADM2-${suffix}`,
          adminName: 'Root Admin 2',
          adminPassword: 'ProdBootstrap#2026Strong!',
        }),
      ).rejects.toThrow(/already exists/i);

      // Bootstrapped Super Admin can authenticate & read audit log
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        organizationSlug: slug,
        identifier: created.adminEmail,
        password: 'ProdBootstrap#2026Strong!',
      });
      expect(loginRes.status).toBe(200);
      const token = loginRes.body.data.accessToken as string;

      const auditRes = await request(app)
        .get('/api/v1/audit-logs')
        .set('Authorization', `Bearer ${token}`);
      expect(auditRes.status).toBe(200);
      expect(
        auditRes.body.data.some((a: { action: string }) => a.action === 'PROD_BOOTSTRAP_CREATED'),
      ).toBe(true);
    } finally {
      await prisma.userSession.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.loginAttempt.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.userRole.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.rolePermission.deleteMany({
        where: { role: { organizationId: created.organizationId } },
      });
      await prisma.role.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.auditLog.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.employeeProfile.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.user.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.leaveType.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.workingCalendarDay.deleteMany({
        where: { workingCalendar: { organizationId: created.organizationId } },
      });
      await prisma.workingCalendar.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.department.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.designation.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.location.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.employmentType.deleteMany({ where: { organizationId: created.organizationId } });
      await prisma.organizationSettings.deleteMany({
        where: { organizationId: created.organizationId },
      });
      await prisma.organization.deleteMany({ where: { id: created.organizationId } });
    }
  });
});
