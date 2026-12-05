import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../../src/config/prisma.js';
import { createApp } from '../../src/app.js';

let dbAvailable = false;
const app = createApp();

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

describe('Phase 1 HTTP Middleware & Contracts', () => {
  it('returns liveness health status without auth', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
  });

  it('rejects unauthenticated access to protected endpoints with 401', async () => {
    const res = await request(app).get('/api/v1/employees');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('validates request payloads via Zod and returns 400 envelope', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ identifier: '', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns standard 404 envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/non-existent-route');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('Phase 1 Database Integration (Auth, RBAC, Tenant Isolation, Employees)', () => {
  it('authenticates seeded employee & enforces RBAC + tenant boundaries', async (ctx) => {
    if (!dbAvailable) {
      ctx.skip();
    }

    const empLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'employee@acme.local',
      password: 'ElmsDev@2026!',
    });
    expect(empLogin.status).toBe(200);
    const empToken = empLogin.body.data.accessToken as string;
    expect(empToken).toBeTruthy();

    // Employee cannot create roles (403)
    const roleCreateRes = await request(app)
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${empToken}`)
      .send({ name: 'Unauthorized Role', code: 'UNAUTH_ROLE' });
    expect(roleCreateRes.status).toBe(403);

    // Employee cannot switch tenant via header (403)
    const crossTenantRes = await request(app)
      .get('/api/v1/employees')
      .set('Authorization', `Bearer ${empToken}`)
      .set('X-Organization-Id', '00000000-0000-0000-0000-000000000099');
    expect(crossTenantRes.status).toBe(403);

    // Employee listing returns only SELF scope (1 record)
    const selfListRes = await request(app)
      .get('/api/v1/employees')
      .set('Authorization', `Bearer ${empToken}`);
    expect(selfListRes.status).toBe(200);
    expect(selfListRes.body.data.length).toBe(1);
    expect(selfListRes.body.data[0].officialEmail).toBe('employee@acme.local');

    // HR Admin logs in via Employee ID and sees org-wide directory
    const hrLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'EMP-0002',
      password: 'ElmsDev@2026!',
    });
    expect(hrLogin.status).toBe(200);
    const hrToken = hrLogin.body.data.accessToken as string;

    const orgListRes = await request(app)
      .get('/api/v1/employees')
      .set('Authorization', `Bearer ${hrToken}`);
    expect(orgListRes.status).toBe(200);
    expect(orgListRes.body.data.length).toBeGreaterThanOrEqual(5);
  });
});
