#!/usr/bin/env node
const rawBase = process.argv[2] || process.env.VERIFY_BASE_URL || 'https://elms-web.onrender.com';
const baseUrl = rawBase.replace(/\/+$/, '');
const identifier = process.env.VERIFY_USER || 'employee@acme.local';
const password = process.env.VERIFY_PASSWORD || 'ElmsDev@2026!';

function assert(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

async function step(name, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    const ms = Math.round(performance.now() - t0);
    console.log(`PASS  ${name} (${ms} ms)${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    const ms = Math.round(performance.now() - t0);
    console.error(`FAIL  ${name} (${ms} ms) — ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

async function main() {
  console.log(`Verifying live ELMS deployment at: ${baseUrl}`);

  await step('Frontend HTML shell (/)', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert(res.ok, `Expected 200, got ${res.status}`);
    const html = await res.text();
    assert(html.includes('<div id="root">'), 'Missing React root container');
    return `HTTP ${res.status}`;
  });

  await step('API Liveness (/api/v1/health)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`, { signal: AbortSignal.timeout(65_000) });
    assert(res.ok, `Expected 200, got ${res.status}`);
    const json = await res.json();
    assert(json.success === true && json.data?.status === 'ok', 'Unexpected health payload');
    assert(res.headers.get('x-content-type-options') === 'nosniff', 'Missing nosniff header');
    return 'status=ok';
  });

  await step('API Readiness & Neon DB (/api/v1/health/ready)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health/ready`);
    const json = await res.json();
    assert(json.data?.checks?.database === 'up', `Database check failed: ${JSON.stringify(json)}`);
    return `database=${json.data.checks.database}, redis=${json.data.checks.redis}`;
  });

  let token = '';
  let cookies = '';
  let csrfToken = '';

  await step(`Auth Login + Cookie/CSRF Proxy (${identifier})`, async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const json = await res.json();
    assert(res.ok && json.success, `Login failed (${res.status}): ${json?.error?.message ?? ''}`);
    token = json.data.accessToken;
    csrfToken = json.data.csrfToken || '';
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    cookies = setCookies.map((c) => c.split(';')[0]).join('; ');
    assert(Boolean(token), 'Missing accessToken');
    return `user=${json.data.user?.officialEmail}`;
  });

  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (cookies && csrfToken) {
    await step('Cookie Refresh + CSRF Rotation (/api/v1/auth/refresh)', async () => {
      const res = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookies,
          'X-CSRF-Token': csrfToken,
        },
        body: '{}',
      });
      const json = await res.json();
      assert(res.ok && json.data?.accessToken, `Refresh failed (${res.status})`);
      token = json.data.accessToken;
      authHeaders.Authorization = `Bearer ${token}`;
      return 'rotated cleanly';
    });
  }

  let casualLeaveTypeId = '';

  await step('Employee Dashboard (/api/v1/dashboard/employee)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/dashboard/employee`, { headers: authHeaders });
    const json = await res.json();
    assert(res.ok && json.success, `Dashboard failed (${res.status})`);
    const casual = (json.data?.balances || []).find((b) => b.leaveType?.code === 'CASUAL');
    casualLeaveTypeId = casual?.leaveTypeId || json.data?.balances?.[0]?.leaveTypeId || '';
    return `balances=${json.data?.balances?.length ?? 0}`;
  });

  if (casualLeaveTypeId) {
    await step('Leave Calculation Engine (/api/v1/leaves/calculate-preview)', async () => {
      const res = await fetch(`${baseUrl}/api/v1/leaves/calculate-preview`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          leaveTypeId: casualLeaveTypeId,
          startDate: '2026-12-23',
          endDate: '2026-12-23',
          startHalf: 'FULL',
          endHalf: 'FULL',
        }),
      });
      const json = await res.json();
      assert(res.ok && json.success, `Preview failed (${res.status})`);
      return `valid=${json.data.valid}, deductibleUnits=${json.data.deductibleUnits}`;
    });
  }

  await step('Personal Report Reconciliation (/api/v1/reports/personal-statement)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/reports/personal-statement`, { headers: authHeaders });
    const json = await res.json();
    assert(res.ok && json.success, `Report failed (${res.status})`);
    return `rows=${json.data?.balances?.length ?? 0}`;
  });

  await step('RBAC Guard (Employee blocked from /api/v1/audit-logs with 403)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/audit-logs`, { headers: authHeaders });
    assert(res.status === 403, `Expected 403, got ${res.status}`);
    return '403 Forbidden';
  });

  console.log('\nAll live ELMS smoke checks passed.');
}

main().catch(() => {
  process.exit(1);
});
