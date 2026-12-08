#!/usr/bin/env node
const BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:4000/api/v1';
const IDENTIFIER = process.env.TEST_USER || 'employee@acme.local';
const PASSWORD = process.env.TEST_PASSWORD || 'ElmsDev@2026!';
const CONCURRENCY = Number(process.env.BENCH_CONCURRENCY || 20);
const TOTAL_REQUESTS = Number(process.env.BENCH_REQUESTS || 200);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main() {
  const loginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: IDENTIFIER, password: PASSWORD }),
  });
  if (!loginRes.ok) {
    throw new Error(`Login failed with ${loginRes.status}`);
  }
  const loginJson = await loginRes.json();
  const token = loginJson.data.accessToken;

  const balRes = await fetch(`${BASE_URL}/balances/me?year=2026`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const balJson = await balRes.json();
  const casual = (balJson.data?.balances || []).find((b) => b.leaveType?.code === 'CASUAL');
  const leaveTypeId = casual?.leaveTypeId;

  const latencies = [];
  let failures = 0;
  let cursor = 0;
  const startedAt = performance.now();

  async function worker() {
    while (true) {
      const i = cursor++;
      if (i >= TOTAL_REQUESTS) break;
      const t0 = performance.now();
      try {
        let res;
        if (i % 3 === 0) {
          res = await fetch(`${BASE_URL}/dashboard/employee`, {
            headers: { Authorization: `Bearer ${token}` },
          });
        } else if (i % 3 === 1 && leaveTypeId) {
          res = await fetch(`${BASE_URL}/leaves/calculate-preview`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              leaveTypeId,
              startDate: '2026-12-21',
              endDate: '2026-12-22',
              startHalf: 'FULL',
              endHalf: 'FULL',
            }),
          });
        } else {
          res = await fetch(`${BASE_URL}/calendars/personal?fromDate=2026-12-01&toDate=2026-12-31`, {
            headers: { Authorization: `Bearer ${token}` },
          });
        }
        if (!res.ok) failures += 1;
        await res.arrayBuffer();
      } catch {
        failures += 1;
      } finally {
        latencies.push(performance.now() - t0);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const elapsedMs = performance.now() - startedAt;
  latencies.sort((a, b) => a - b);

  const report = {
    totalRequests: TOTAL_REQUESTS,
    concurrency: CONCURRENCY,
    failures,
    errorRate: `${((failures / TOTAL_REQUESTS) * 100).toFixed(2)}%`,
    durationMs: Math.round(elapsedMs),
    throughputRps: Number(((TOTAL_REQUESTS / elapsedMs) * 1000).toFixed(1)),
    p50Ms: Number(percentile(latencies, 50).toFixed(1)),
    p95Ms: Number(percentile(latencies, 95).toFixed(1)),
    p99Ms: Number(percentile(latencies, 99).toFixed(1)),
  };

  console.log('ELMS Load Benchmark Report:', JSON.stringify(report, null, 2));
  if (failures > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
