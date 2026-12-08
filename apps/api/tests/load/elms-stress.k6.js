import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  scenarios: {
    api_read_and_preview: {
      executor: 'ramping-vus',
      startVUs: 2,
      stages: [
        { duration: '15s', target: 10 },
        { duration: '30s', target: 25 },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost:4000/api/v1';
const IDENTIFIER = __ENV.TEST_USER || 'employee@acme.local';
const PASSWORD = __ENV.TEST_PASSWORD || 'ElmsDev@2026!';

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ identifier: IDENTIFIER, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(loginRes, { 'login status is 200': (r) => r.status === 200 });
  const body = loginRes.json();
  const token = body.data.accessToken;

  const balancesRes = http.get(`${BASE_URL}/balances/me?year=2026`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const balances = balancesRes.json()?.data?.balances || [];
  const casual = balances.find((b) => b.leaveType && b.leaveType.code === 'CASUAL');
  return { token, casualLeaveTypeId: casual ? casual.leaveTypeId : null };
}

export default function (data) {
  const authHeaders = {
    Authorization: `Bearer ${data.token}`,
    'Content-Type': 'application/json',
  };

  const dashRes = http.get(`${BASE_URL}/dashboard/employee`, { headers: authHeaders });
  check(dashRes, {
    'dashboard 200': (r) => r.status === 200,
  });

  if (data.casualLeaveTypeId) {
    const previewRes = http.post(
      `${BASE_URL}/leaves/calculate-preview`,
      JSON.stringify({
        leaveTypeId: data.casualLeaveTypeId,
        startDate: '2026-12-21',
        endDate: '2026-12-22',
        startHalf: 'FULL',
        endHalf: 'FULL',
      }),
      { headers: authHeaders },
    );
    check(previewRes, {
      'preview 200': (r) => r.status === 200,
    });
  }

  const calRes = http.get(`${BASE_URL}/calendars/personal?fromDate=2026-12-01&toDate=2026-12-31`, {
    headers: authHeaders,
  });
  check(calRes, {
    'calendar 200': (r) => r.status === 200,
  });

  sleep(0.5);
}
