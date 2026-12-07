import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api-client';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/primitives';

interface PersonalCalendarPayload {
  fromDate: string;
  toDate: string;
  workingDaysOfWeek: number[];
  events: Array<{
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    startHalf: string;
    endHalf: string;
    deductibleUnits: number;
    status: string;
    reason: string;
    leaveType: { id: string; code: string; name: string; displayColor: string; category: string };
  }>;
  holidays: Array<{
    id: string;
    name: string;
    date: string;
    holidayType: string;
    isHalfDay: boolean;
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

export function PersonalCalendarPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(now.getUTCMonth());

  const bounds = useMemo(() => monthBounds(year, month), [year, month]);

  const query = useQuery({
    queryKey: ['personal-calendar', bounds.fromDate, bounds.toDate],
    queryFn: async () =>
      (
        await apiFetch<PersonalCalendarPayload>(
          `/calendars/personal?fromDate=${bounds.fromDate}&toDate=${bounds.toDate}`,
        )
      ).data,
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
    const arr: Array<{ iso: string | null; dayNum: number | null; weekday: number | null }> = [];
    for (let i = 0; i < bounds.firstWeekday; i += 1) arr.push({ iso: null, dayNum: null, weekday: null });
    for (let d = 1; d <= bounds.daysInMonth; d += 1) {
      const dt = new Date(Date.UTC(year, month, d));
      const iso = dt.toISOString().slice(0, 10);
      arr.push({ iso, dayNum: d, weekday: dt.getUTCDay() });
    }
    return arr;
  }, [bounds, year, month]);

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{monthLabel}</h2>
          <p className="text-xs text-slate-500">
            Your leave requests, scheduled non-working days, and assigned holidays
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <Link to="/leaves/apply">
            <Button size="sm">
              <CalendarPlus className="h-4 w-4" />
              Apply Leave
            </Button>
          </Link>
        </div>
      </Card>

      <Card className="p-4">
        {query.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : query.isError || !query.data ? (
          <ErrorState message="Failed to load personal calendar" onRetry={() => void query.refetch()} />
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
                if (!cell.iso || cell.weekday === null) {
                  return <div key={`empty-${idx}`} className="hidden sm:block min-h-24 rounded-lg bg-slate-50/60" />;
                }
                const isWorkingDay = query.data.workingDaysOfWeek.includes(cell.weekday);
                const dayHolidays = query.data.holidays.filter((h) => h.date === cell.iso);
                const dayLeaves = query.data.events.filter(
                  (e) => e.startDate <= cell.iso! && e.endDate >= cell.iso!,
                );
                const isToday = cell.iso === todayIso;

                return (
                  <div
                    key={cell.iso}
                    className={`min-h-24 rounded-lg border p-2 text-xs ${
                      isToday
                        ? 'border-indigo-400 bg-indigo-50/30'
                        : !isWorkingDay
                          ? 'border-slate-200 bg-slate-50'
                          : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          isToday ? 'text-indigo-700' : 'text-slate-700'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {!isWorkingDay && (
                        <span className="text-[10px] text-slate-400">Off</span>
                      )}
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
                          title={`${ev.leaveType.name} (${ev.status})`}
                        >
                          {ev.leaveType.code} · {ev.status === 'APPROVED' ? 'Approved' : ev.status}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                My Leave Events in {monthLabel}
              </h3>
              {query.data.events.length === 0 ? (
                <EmptyState
                  title="No personal leave events this month"
                  description="Your submitted, pending, approved, and cancelled requests for this month appear here."
                  action={
                    <Link to="/leaves/apply">
                      <Button size="sm">Apply for Leave</Button>
                    </Link>
                  }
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
                        <span className="font-mono font-semibold text-slate-900">{ev.referenceNumber}</span>
                        <span className="text-slate-600">{ev.leaveType.name}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-slate-600">
                          {ev.startDate} → {ev.endDate} ({ev.deductibleUnits}d)
                        </span>
                        <Badge
                          tone={
                            ev.status === 'APPROVED'
                              ? 'emerald'
                              : ev.status === 'REJECTED' || ev.status === 'CANCELLED'
                                ? 'rose'
                                : 'amber'
                          }
                        >
                          {ev.status}
                        </Badge>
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
