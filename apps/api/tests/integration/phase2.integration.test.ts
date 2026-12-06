import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../../src/config/prisma.js';
import { createApp } from '../../src/app.js';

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

describe('Phase 2 Integration: Leave Types, Calendars & Versioned Policies', () => {
  it('enforces RBAC on admin configuration endpoints and allows employee read views', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const empLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'employee@acme.local',
      password: 'ElmsDev@2026!',
    });
    expect(empLogin.status).toBe(200);
    const empToken = empLogin.body.data.accessToken as string;

    const adminLtAttempt = await request(app)
      .post('/api/v1/admin/leave-types')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ code: 'NOPE', name: 'Blocked' });
    expect(adminLtAttempt.status).toBe(403);

    const publicLtRes = await request(app)
      .get('/api/v1/leave-types')
      .set('Authorization', `Bearer ${empToken}`);
    expect(publicLtRes.status).toBe(200);
    expect(publicLtRes.body.data.length).toBeGreaterThanOrEqual(17);

    const publicHolRes = await request(app)
      .get('/api/v1/calendars/holidays?year=2026')
      .set('Authorization', `Bearer ${empToken}`);
    expect(publicHolRes.status).toBe(200);
    expect(publicHolRes.body.data.holidays.length).toBeGreaterThanOrEqual(1);
  });

  it('supports leave type deactivation without deletion, CSV holiday import, and immutable policy versioning', async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const hrLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'hradmin@acme.local',
      password: 'ElmsDev@2026!',
    });
    expect(hrLogin.status).toBe(200);
    const hrToken = hrLogin.body.data.accessToken as string;

    const suffix = crypto.randomUUID().slice(0, 6).toUpperCase();

    // 1. Leave type create & deactivate without history erasure
    const ltCreate = await request(app)
      .post('/api/v1/admin/leave-types')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        code: `VOL_${suffix}`,
        name: `Volunteer ${suffix}`,
        displayColor: '#10b981',
        category: 'LEAVE',
        isPaid: true,
      });
    expect(ltCreate.status).toBe(201);
    const ltId = ltCreate.body.data.id as string;

    const ltDeactivate = await request(app)
      .patch(`/api/v1/admin/leave-types/${ltId}/status`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ isActive: false, reason: 'Seasonal pause' });
    expect(ltDeactivate.status).toBe(200);
    expect(ltDeactivate.body.data.isActive).toBe(false);

    // 2. Holiday calendar + CSV import with partial invalid row handling
    const hcCreate = await request(app)
      .post('/api/v1/admin/holiday-calendars')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        name: `Test Cal ${suffix}`,
        code: `TC_${suffix}`,
        year: 2026,
      });
    expect(hcCreate.status).toBe(201);
    const hcId = hcCreate.body.data.id as string;

    const csvImport = await request(app)
      .post(`/api/v1/admin/holiday-calendars/${hcId}/import`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        skipErrors: true,
        csvContent: [
          'name,date,holidayType,isHalfDay',
          'Spring Break,2026-04-10,COMPANY,false',
          'Broken Row,not-a-date,PUBLIC,false',
        ].join('\n'),
      });
    expect(csvImport.status).toBe(200);
    expect(csvImport.body.data.importedCount).toBe(1);
    expect(csvImport.body.data.errors).toHaveLength(1);

    // 3. Policy versioning: create v1 ACTIVE, reject edit of ACTIVE v1, clone v2, activate v2, resolve historical vs new
    const policyCreate = await request(app)
      .post('/api/v1/admin/leave-policies')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        name: `Policy ${suffix}`,
        code: `POL_${suffix}`,
        activateImmediately: true,
        initialVersion: {
          effectiveFrom: '2026-01-01',
          leaveTypes: [
            {
              leaveTypeId: ltId,
              annualEntitlement: 5,
              sandwichRule: { mode: 'DISABLED' },
              accrualRule: { frequency: 'FRONT_LOADED', prorationMethod: 'NONE', roundingMode: 'NONE' },
              carryForwardRule: { enabled: false, maxCarryForwardDays: 0, consumptionPriority: 'CURRENT_FIRST' },
              encashmentRule: { enabled: false, minBalanceToRetain: 0, maxEncashmentDays: 0, requiresHrApproval: true },
            },
          ],
        },
      });
    expect(policyCreate.status).toBe(201);
    const policyId = policyCreate.body.data.id as string;
    const v1Id = policyCreate.body.data.versions[0].id as string;

    // Active v1 cannot be mutated in place (409)
    const editActiveAttempt = await request(app)
      .put(`/api/v1/admin/leave-policies/${policyId}/versions/${v1Id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ effectiveFrom: '2026-01-01', leaveTypes: [] });
    expect(editActiveAttempt.status).toBe(409);

    // Clone into v2 effective 2026-07-01
    const v2Create = await request(app)
      .post(`/api/v1/admin/leave-policies/${policyId}/versions`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        effectiveFrom: '2026-07-01',
        cloneFromVersionId: v1Id,
      });
    expect(v2Create.status).toBe(201);
    const v2Id = v2Create.body.data.id as string;
    expect(v2Create.body.data.versionNumber).toBe(2);

    const v2Activate = await request(app)
      .post(`/api/v1/admin/leave-policies/${policyId}/versions/${v2Id}/activate`)
      .set('Authorization', `Bearer ${hrToken}`);
    expect(v2Activate.status).toBe(200);
    expect(v2Activate.body.data.status).toBe('ACTIVE');

    // Past date resolves v1 (archived historical snapshot), future date resolves v2 (active)
    const resolvePast = await request(app)
      .get(`/api/v1/admin/leave-policies/${policyId}/resolve?date=2026-03-15`)
      .set('Authorization', `Bearer ${hrToken}`);
    expect(resolvePast.status).toBe(200);
    expect(resolvePast.body.data.id).toBe(v1Id);

    const resolveFuture = await request(app)
      .get(`/api/v1/admin/leave-policies/${policyId}/resolve?date=2026-08-01`)
      .set('Authorization', `Bearer ${hrToken}`);
    expect(resolveFuture.status).toBe(200);
    expect(resolveFuture.body.data.id).toBe(v2Id);

    // Cleanup synthetic test records
    await prisma.leavePolicy.delete({ where: { id: policyId } });
    await prisma.holidayCalendar.delete({ where: { id: hcId } });
    await prisma.leaveType.delete({ where: { id: ltId } });
  });
});
