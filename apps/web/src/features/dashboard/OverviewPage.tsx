import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Bell,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ClipboardList,
  Clock,
  Users,
  Wallet,
} from 'lucide-react';
import { PERMISSIONS } from '@elms/shared';
import { apiFetch } from '../../lib/api-client';
import { useAuth } from '../auth/AuthContext';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from '../../components/ui/primitives';

interface DashboardPayload {
  leaveYear: number;
  policyName: string | null;
  summary: {
    totalAvailable: number;
    totalConsumed: number;
    totalPendingReserved: number;
    pendingRequestCount: number;
    approvedUpcomingCount: number;
    unreadNotificationCount: number;
    pendingApprovalsCount: number;
  };
  balances: Array<{
    leaveTypeId: string;
    availableBalance: number;
    pendingReserved: number;
    consumed: number;
    leaveType: { id: string; code: string; name: string; displayColor: string; isPaid: boolean };
  }>;
  recentRequests: Array<{
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
    leaveType: { code: string; name: string; displayColor: string };
  }>;
  upcomingLeaves: Array<{
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
    leaveType: { code: string; name: string; displayColor: string };
  }>;
  upcomingHolidays: Array<{
    id: string;
    name: string;
    date: string;
    holidayType: string;
    isHalfDay: boolean;
  }>;
}

interface PersonalCalendarMini {
  workingDaysOfWeek: number[];
  events: Array<{
    id: string;
    startDate: string;
    endDate: string;
    status: string;
    leaveType: { code: string; displayColor: string };
  }>;
  holidays: Array<{ id: string; name: string; date: string }>;
}

function statusTone(status: string): 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate' {
  if (status === 'APPROVED') return 'emerald';
  if (status.startsWith('PENDING') || status.startsWith('CANCELLATION')) return 'amber';
  if (status === 'REJECTED' || status === 'REVOKED') return 'rose';
  if (status === 'SUBMITTED') return 'indigo';
  return 'slate';
}

export function OverviewPage() {
  const { user, hasPermission } = useAuth();

  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const monthStart = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const monthEndDate = new Date(Date.UTC(year, month + 1, 0));
  const monthEnd = monthEndDate.toISOString().slice(0, 10);
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const daysInMonth = monthEndDate.getUTCDate();
  const monthTitle = new Date(Date.UTC(year, month, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const dashboardQuery = useQuery({
    queryKey: ['dashboard-employee'],
    queryFn: async () => (await apiFetch<DashboardPayload>('/dashboard/employee')).data,
  });

  const miniCalQuery = useQuery({
    queryKey: ['personal-calendar', monthStart, monthEnd],
    enabled: hasPermission(PERMISSIONS.LEAVE_READ),
    queryFn: async () =>
      (await apiFetch<PersonalCalendarMini>(`/calendars/personal?fromDate=${monthStart}&toDate=${monthEnd}`)).data,
  });

  const chartData = useMemo(() => {
    const balances = dashboardQuery.data?.balances ?? [];
    return balances.slice(0, 8).map((b) => ({
      name: b.leaveType.code,
      fullName: b.leaveType.name,
      Available: Number(b.availableBalance.toFixed(2)),
      Reserved: Number(b.pendingReserved.toFixed(2)),
      Consumed: Number(b.consumed.toFixed(2)),
    }));
  }, [dashboardQuery.data]);

  const miniCells = useMemo(() => {
    const arr: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstWeekday; i += 1) arr.push({ iso: null, day: null });
    for (let d = 1; d <= daysInMonth; d += 1) {
      arr.push({
        iso: `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      });
    }
    return arr;
  }, [firstWeekday, daysInMonth, year, month]);

  if (dashboardQuery.isLoading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton rows={3} />
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <ErrorState
        message="Unable to load dashboard metrics"
        onRetry={() => void dashboardQuery.refetch()}
      />
    );
  }

  const dash = dashboardQuery.data;

  return (
    <div className="space-y-6">
      {/* Greeting Header */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="indigo">{user?.organization.code}</Badge>
              <Badge tone="slate">Leave Year {dash.leaveYear}</Badge>
              {dash.policyName && <Badge tone="emerald">{dash.policyName}</Badge>}
            </div>
            <h2 className="mt-3 text-xl font-semibold text-slate-900">
              Welcome back, {user?.employeeProfile?.legalName ?? user?.officialEmail}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {user?.organization.name} · Timezone:{' '}
              <span className="font-mono text-slate-700">{user?.organization.defaultTimezone}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasPermission(PERMISSIONS.LEAVE_APPROVE) && dash.summary.pendingApprovalsCount > 0 && (
              <Link to="/approvals">
                <Button variant="outline" size="sm">
                  <CheckSquare className="h-4 w-4 text-amber-600" />
                  {dash.summary.pendingApprovalsCount} Pending Approval(s)
                </Button>
              </Link>
            )}
            <Link to="/notifications">
              <Button variant="outline" size="sm">
                <Bell className="h-4 w-4" />
                {dash.summary.unreadNotificationCount} Unread
              </Button>
            </Link>
            {hasPermission(PERMISSIONS.LEAVE_APPLY) && (
              <Link to="/leaves/apply">
                <Button size="sm">
                  <CalendarPlus className="h-4 w-4" />
                  Apply Leave
                </Button>
              </Link>
            )}
          </div>
        </div>
      </Card>

      {/* Real KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Available Paid Leave</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {dash.summary.totalAvailable.toFixed(2)}{' '}
            <span className="text-xs font-normal text-slate-500">days</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {dash.summary.totalPendingReserved.toFixed(2)} days reserved
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Pending Requests</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {dash.summary.pendingRequestCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {dash.summary.approvedUpcomingCount} upcoming approved
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Consumed YTD</span>
            <ClipboardList className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900">
            {dash.summary.totalConsumed.toFixed(2)}{' '}
            <span className="text-xs font-normal text-slate-500">days</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">Across paid leave types</div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Next Holiday</span>
            <CalendarDays className="h-4 w-4 text-emerald-600" />
          </div>
          {dash.upcomingHolidays[0] ? (
            <>
              <div className="mt-2 truncate text-base font-semibold text-slate-900">
                {dash.upcomingHolidays[0].name}
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                {dash.upcomingHolidays[0].date} ({dash.upcomingHolidays[0].holidayType})
              </div>
            </>
          ) : (
            <div className="mt-2 text-sm text-slate-500">No upcoming holidays</div>
          )}
        </Card>
      </div>

      {/* Balance Chart + Mini Monthly Calendar */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Leave Balance Breakdown</h3>
              <p className="text-xs text-slate-500">Available, reserved, and consumed days by leave type</p>
            </div>
            <Link to="/balances" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Full Ledger →
            </Link>
          </div>
          {chartData.length === 0 ? (
            <EmptyState
              title="No leave balance accounts initialized"
              description="Balance accounts appear once a leave policy is assigned."
            />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="Available" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Reserved" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Consumed" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{monthTitle}</h3>
              <p className="text-xs text-slate-500">Personal calendar</p>
            </div>
            <Link to="/my-calendar" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Expand →
            </Link>
          </div>
          {miniCalQuery.isLoading ? (
            <LoadingSkeleton rows={4} />
          ) : (
            <div>
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400 mb-1">
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                  <div key={`${d}-${i}`}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
                {miniCells.map((cell, idx) => {
                  if (!cell.iso) return <div key={`m-empty-${idx}`} className="h-8" />;
                  const isHoliday = miniCalQuery.data?.holidays.some((h) => h.date === cell.iso);
                  const leaveEv = miniCalQuery.data?.events.find(
                    (e) => e.startDate <= cell.iso! && e.endDate >= cell.iso!,
                  );
                  const isToday = cell.iso === new Date().toISOString().slice(0, 10);

                  return (
                    <div
                      key={cell.iso}
                      title={
                        isHoliday
                          ? miniCalQuery.data?.holidays.find((h) => h.date === cell.iso)?.name
                          : leaveEv
                            ? `${leaveEv.leaveType.code} (${leaveEv.status})`
                            : cell.iso
                      }
                      className={`flex h-8 items-center justify-center rounded-md font-mono ${
                        leaveEv
                          ? 'font-semibold text-white'
                          : isHoliday
                            ? 'bg-emerald-100 font-semibold text-emerald-800'
                            : isToday
                              ? 'border border-indigo-500 font-bold text-indigo-700'
                              : 'text-slate-700 hover:bg-slate-100'
                      }`}
                      style={leaveEv ? { backgroundColor: leaveEv.leaveType.displayColor } : undefined}
                    >
                      {cell.day}
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded bg-emerald-100 border border-emerald-300" />
                  Holiday
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded bg-indigo-600" />
                  Leave
                </span>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Recent Requests + Upcoming Holidays */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Recent Leave Requests</h3>
            <Link to="/leaves" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              View All →
            </Link>
          </div>
          {dash.recentRequests.length === 0 ? (
            <EmptyState
              title="No leave requests yet"
              description="Submit your first leave request with live working-day & balance preview."
              action={
                hasPermission(PERMISSIONS.LEAVE_APPLY) ? (
                  <Link to="/leaves/apply">
                    <Button size="sm">Apply Leave</Button>
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-slate-200">
              {dash.recentRequests.map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: req.leaveType.displayColor }}
                    />
                    <div>
                      <div className="font-medium text-slate-900">
                        {req.leaveType.name}{' '}
                        <span className="font-mono text-slate-400">({req.referenceNumber})</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {req.startDate} → {req.endDate} · {req.deductibleUnits.toFixed(2)}d
                      </div>
                    </div>
                  </div>
                  <Badge tone={statusTone(req.status)}>{req.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Upcoming Holidays</h3>
            <Link to="/holidays" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Full Calendar →
            </Link>
          </div>
          {dash.upcomingHolidays.length === 0 ? (
            <EmptyState
              title="No upcoming holidays"
              description="No remaining holidays are scheduled on your calendar for this year."
            />
          ) : (
            <div className="divide-y divide-slate-200">
              {dash.upcomingHolidays.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <div className="font-medium text-slate-900">{h.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{h.date}</div>
                  </div>
                  <Badge tone="emerald">{h.isHalfDay ? `${h.holidayType} · Half` : h.holidayType}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Role-scoped Quick Links */}
      <Card className="p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Workspace Shortcuts</h3>
        <div className="flex flex-wrap gap-2">
          {hasPermission(PERMISSIONS.LEAVE_READ) && (
            <Link to="/team-calendar">
              <Button variant="outline" size="sm">
                <CalendarDays className="h-3.5 w-3.5" />
                Team Calendar
              </Button>
            </Link>
          )}
          {hasPermission(PERMISSIONS.LEAVE_APPROVE) && (
            <Link to="/team">
              <Button variant="outline" size="sm">
                <Users className="h-3.5 w-3.5" />
                Team Overview
              </Button>
            </Link>
          )}
          {hasPermission(PERMISSIONS.DELEGATION_MANAGE) && (
            <Link to="/delegations">
              <Button variant="outline" size="sm">
                Delegations
              </Button>
            </Link>
          )}
          {hasPermission(PERMISSIONS.EMPLOYEE_READ) && (
            <Link to="/employees">
              <Button variant="outline" size="sm">
                Employee Directory
              </Button>
            </Link>
          )}
          {hasPermission(PERMISSIONS.POLICY_MANAGE) && (
            <Link to="/admin/policies">
              <Button variant="outline" size="sm">
                Leave Policies
              </Button>
            </Link>
          )}
          {hasPermission(PERMISSIONS.SETTINGS_MANAGE) && (
            <Link to="/admin/settings">
              <Button variant="outline" size="sm">
                Organization Settings
              </Button>
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
