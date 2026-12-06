import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../lib/api-client';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/primitives';

interface TeamCalendarPayload {
  fromDate: string;
  toDate: string;
  sensitiveReasonsMasked: boolean;
  members: Array<{
    id: string;
    employeeId: string;
    legalName: string;
    department: { name: string };
  }>;
  events: Array<{
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
    reason: string | null;
    employee: { id: string; employeeId: string; legalName: string };
    leaveType: { code: string; name: string; displayColor: string };
  }>;
  holidays: Array<{
    id: string;
    name: string;
    date: string;
    holidayType: string;
  }>;
}

function monthBounds(year: number, monthIndex: number) {
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  return {
    fromDate: start.toISOString().slice(0, 10),
    toDate: end.toISOString().slice(0, 10),
    daysInMonth: end.getUTCDate(),
    firstWeekday: start.getUTCDay(),
  };
}

export function TeamCalendarPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth());

  const bounds = useMemo(() => monthBounds(year, month), [year, month]);

  const query = useQuery({
    queryKey: ['team-calendar', bounds.fromDate, bounds.toDate],
    queryFn: async () =>
      (await apiFetch<TeamCalendarPayload>(`/calendars/team?fromDate=${bounds.fromDate}&toDate=${bounds.toDate}`))
        .data,
  });

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, month + delta, 1));
    setYear(dt.getUTCFullYear());
    setMonth(dt.getUTCMonth());
  };

  const monthLabel = new Date(Date.UTC(year, month, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const cells = useMemo(() => {
    const arr: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < bounds.firstWeekday; i += 1) arr.push({ iso: null, dayNum: null });
    for (let d = 1; d <= bounds.daysInMonth; d += 1) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      arr.push({ iso, dayNum: d });
    }
    return arr;
  }, [bounds, year, month]);

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{monthLabel}</h2>
          <p className="text-xs text-slate-500">
            Scope-filtered team leaves and public holidays
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => shiftMonth(-1)}>
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const t = new Date();
              setYear(t.getUTCFullYear());
              setMonth(t.getUTCMonth());
            }}
          >
            Today
          </Button>
          <Button variant="outline" size="sm" onClick={() => shiftMonth(1)}>
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </Card>

      {query.data?.sensitiveReasonsMasked && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-xs text-slate-700">
          <ShieldAlert className="h-4 w-4 text-slate-500 shrink-0" />
          Privacy mode active: personal leave reasons and medical attachments are hidden on the team calendar.
        </div>
      )}

      <Card className="p-4">
        {query.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : query.isError || !query.data ? (
          <ErrorState message="Failed to load team calendar" onRetry={() => void query.refetch()} />
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold text-slate-500">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
              {cells.map((cell, idx) => {
                if (!cell.iso) {
                  return <div key={`empty-${idx}`} className="hidden sm:block min-h-24 rounded-lg bg-slate-50/60" />;
                }
                const dayHolidays = query.data!.holidays.filter((h) => h.date === cell.iso);
                const dayLeaves = query.data!.events.filter(
                  (e) => e.startDate <= cell.iso! && e.endDate >= cell.iso!,
                );
                return (
                  <div
                    key={cell.iso}
                    className="min-h-24 rounded-lg border border-slate-200 bg-white p-2 text-xs"
                  >
                    <div className="font-mono text-[11px] font-semibold text-slate-700 mb-1">
                      {cell.dayNum}
                    </div>
                    <div className="space-y-1">
                      {dayHolidays.map((h) => (
                        <div
                          key={h.id}
                          className="truncate rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
                          title={h.name}
                        >
                          {h.name}
                        </div>
                      ))}
                      {dayLeaves.map((ev) => (
                        <div
                          key={ev.id}
                          className="truncate rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
                          style={{ backgroundColor: ev.leaveType.displayColor }}
                          title={`${ev.employee.legalName} — ${ev.leaveType.name} (${ev.status})`}
                        >
                          {ev.employee.legalName.split(' ')[0]} · {ev.leaveType.code}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                Leave Events in {monthLabel}
              </h3>
              {query.data.events.length === 0 ? (
                <EmptyState
                  title="No team leaves scheduled this month"
                  description="Approved and pending leaves for employees in your scope will appear here."
                />
              ) : (
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                  {query.data.events.map((ev) => (
                    <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: ev.leaveType.displayColor }}
                        />
                        <span className="font-semibold text-slate-900">{ev.employee.legalName}</span>
                        <span className="text-slate-500">({ev.leaveType.name})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-slate-600">
                          {ev.startDate} → {ev.endDate} ({ev.deductibleUnits}d)
                        </span>
                        <Badge tone={ev.status === 'APPROVED' ? 'emerald' : 'amber'}>{ev.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
