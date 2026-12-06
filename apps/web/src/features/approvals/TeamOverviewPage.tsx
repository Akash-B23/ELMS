import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarDays, CheckSquare, Clock, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api-client';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/primitives';

interface TeamOverviewResponse {
  summary: {
    teamCount: number;
    onLeaveTodayCount: number;
    upcomingLeavesCount: number;
    pendingApprovalsCount: number;
  };
  members: Array<{
    id: string;
    employeeId: string;
    legalName: string;
    officialEmail: string;
    employmentStatus: string;
    department: { name: string; code: string };
    designation: { name: string };
    onLeaveToday: boolean;
    activeLeave: {
      referenceNumber: string;
      startDate: string;
      endDate: string;
      leaveType: { code: string; name: string; displayColor: string };
    } | null;
    balances: Array<{
      availableBalance: number;
      pendingReserved: number;
      consumed: number;
      leaveType: { code: string; name: string; displayColor: string };
    }>;
  }>;
  upcomingLeaves: Array<{
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
    employee: { employeeId: string; legalName: string };
    leaveType: { code: string; name: string; displayColor: string };
  }>;
}

export function TeamOverviewPage() {
  const query = useQuery({
    queryKey: ['team-overview'],
    queryFn: async () => (await apiFetch<TeamOverviewResponse>('/approvals/team-overview')).data,
  });

  if (query.isLoading) {
    return (
      <Card>
        <LoadingSkeleton rows={6} />
      </Card>
    );
  }

  if (query.isError || !query.data) {
    return (
      <ErrorState
        message="Unable to load team overview"
        onRetry={() => void query.refetch()}
      />
    );
  }

  const { summary, members, upcomingLeaves } = query.data;

  const kpis = [
    { label: 'Team Members', value: summary.teamCount, icon: Users, tone: 'bg-indigo-50 text-indigo-600' },
    { label: 'On Leave Today', value: summary.onLeaveTodayCount, icon: CalendarDays, tone: 'bg-amber-50 text-amber-600' },
    { label: 'Upcoming (14d)', value: summary.upcomingLeavesCount, icon: Clock, tone: 'bg-sky-50 text-sky-600' },
    { label: 'Pending Approvals', value: summary.pendingApprovalsCount, icon: CheckSquare, tone: 'bg-rose-50 text-rose-600' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="p-4 flex items-center gap-4">
              <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${kpi.tone}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                <div className="text-2xl font-bold text-slate-900 font-mono">{kpi.value}</div>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Team Members & Leave Balances</h2>
        <div className="flex gap-2">
          <Link to="/team-calendar">
            <Button variant="outline" size="sm">
              <CalendarDays className="h-4 w-4" />
              Team Calendar
            </Button>
          </Link>
          <Link to="/approvals">
            <Button size="sm">
              <CheckSquare className="h-4 w-4" />
              Pending Approvals ({summary.pendingApprovalsCount})
            </Button>
          </Link>
        </div>
      </div>

      <Card className="overflow-hidden">
        {members.length === 0 ? (
          <EmptyState
            title="No direct or team reports found"
            description="Employees reporting to you or within your management scope will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Employee</th>
                  <th className="px-4 py-3 font-medium">Role / Dept</th>
                  <th className="px-4 py-3 font-medium">Availability Today</th>
                  <th className="px-4 py-3 font-medium">Current Year Balances</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {members.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900">{m.legalName}</div>
                      <div className="font-mono text-slate-400">{m.employeeId}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{m.designation.name}</div>
                      <div className="text-slate-400">{m.department.name}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {m.onLeaveToday && m.activeLeave ? (
                        <div>
                          <Badge tone="amber">On {m.activeLeave.leaveType.name}</Badge>
                          <div className="mt-1 font-mono text-[11px] text-slate-500">
                            Until {m.activeLeave.endDate}
                          </div>
                        </div>
                      ) : (
                        <Badge tone="emerald">Available</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {m.balances.slice(0, 4).map((b) => (
                          <span
                            key={b.leaveType.code}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-mono text-slate-700"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: b.leaveType.displayColor }}
                            />
                            {b.leaveType.code}: {b.availableBalance.toFixed(1)}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Upcoming Team Absences (Next 14 Days)</h3>
        {upcomingLeaves.length === 0 ? (
          <p className="text-xs text-slate-500">No upcoming approved or pending team leaves in the next 14 days.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {upcomingLeaves.map((l) => (
              <div key={l.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{l.employee.legalName}</span>
                  <Badge tone={l.status === 'APPROVED' ? 'emerald' : 'amber'}>{l.status}</Badge>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-slate-600">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: l.leaveType.displayColor }}
                  />
                  {l.leaveType.name} ({l.deductibleUnits}d)
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  {l.startDate} → {l.endDate}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
