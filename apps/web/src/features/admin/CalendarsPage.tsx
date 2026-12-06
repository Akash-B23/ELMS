import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Plus, Trash2, Upload, UserCheck } from 'lucide-react';
import { HOLIDAY_TYPES, SCHEDULE_TYPES, type HolidayType, type ScheduleType } from '@elms/shared';
import { apiFetch, ApiClientError } from '../../lib/api-client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingSkeleton,
  Modal,
  Select,
} from '../../components/ui/primitives';

interface WorkingDay {
  dayIndex: number;
  isWorking: boolean;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number;
  isHalfDay: boolean;
}

interface WorkingCalendarItem {
  id: string;
  name: string;
  code: string;
  scheduleType: ScheduleType;
  hoursPerDay: string;
  cycleLengthDays: number;
  isDefault: boolean;
  days: WorkingDay[];
  _count: { employees: number };
}

interface HolidayItem {
  id: string;
  name: string;
  date: string;
  holidayType: HolidayType;
  isHalfDay: boolean;
}

interface HolidayCalendarItem {
  id: string;
  name: string;
  code: string;
  year: number;
  isDefault: boolean;
  location: { id: string; name: string } | null;
  holidays: HolidayItem[];
  _count: { employees: number };
}

interface RefItem {
  id: string;
  name: string;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function buildPresetDays(type: ScheduleType, cycleLen = 7): WorkingDay[] {
  return Array.from({ length: cycleLen }, (_, idx) => {
    const isWorking =
      type === 'MON_FRI'
        ? idx >= 1 && idx <= 5
        : type === 'MON_SAT'
          ? idx >= 1 && idx <= 6
          : idx % 7 < 5;
    return {
      dayIndex: idx,
      isWorking,
      startTime: isWorking ? '09:00' : null,
      endTime: isWorking ? (type === 'MON_SAT' && idx === 6 ? '13:00' : '18:00') : null,
      breakMinutes: isWorking ? 60 : 0,
      isHalfDay: type === 'MON_SAT' && idx === 6,
    };
  });
}

export function CalendarsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'working' | 'holiday'>('working');

  // Working calendar state
  const [wcOpen, setWcOpen] = useState(false);
  const [wcName, setWcName] = useState('');
  const [wcCode, setWcCode] = useState('');
  const [wcType, setWcType] = useState<ScheduleType>('MON_FRI');
  const [wcHours, setWcHours] = useState('8');
  const [wcCycle, setWcCycle] = useState('7');
  const [wcDefault, setWcDefault] = useState(false);
  const [wcDays, setWcDays] = useState<WorkingDay[]>(() => buildPresetDays('MON_FRI', 7));

  // Holiday calendar state
  const [hcOpen, setHcOpen] = useState(false);
  const [hcName, setHcName] = useState('');
  const [hcCode, setHcCode] = useState('');
  const [hcYear, setHcYear] = useState(String(new Date().getFullYear()));
  const [hcLocId, setHcLocId] = useState('');
  const [selectedHcId, setSelectedHcId] = useState<string | null>(null);

  // Add holiday / Import CSV / Assign modals
  const [addHolOpen, setAddHolOpen] = useState(false);
  const [holName, setHolName] = useState('');
  const [holDate, setHolDate] = useState('');
  const [holType, setHolType] = useState<HolidayType>('PUBLIC');
  const [holHalf, setHolHalf] = useState(false);

  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('name,date,holidayType,isHalfDay,description\nFounders Day,2026-08-15,COMPANY,false,Company anniversary');
  const [csvSkipErrors, setCsvSkipErrors] = useState(true);
  const [csvResult, setCsvResult] = useState<{
    importedCount: number;
    skippedCount: number;
    errors: Array<{ rowNumber: number; field: string; message: string }>;
  } | null>(null);

  const [assignTarget, setAssignTarget] = useState<{ kind: 'working' | 'holiday'; id: string; name: string } | null>(null);
  const [assignDeptId, setAssignDeptId] = useState('');
  const [assignLocId, setAssignLocId] = useState('');

  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const workingQuery = useQuery({
    queryKey: ['working-calendars'],
    queryFn: async () => (await apiFetch<WorkingCalendarItem[]>('/admin/working-calendars')).data,
  });
  const holidayQuery = useQuery({
    queryKey: ['holiday-calendars'],
    queryFn: async () => (await apiFetch<HolidayCalendarItem[]>('/admin/holiday-calendars')).data,
  });
  const locationsQuery = useQuery({
    queryKey: ['structure', 'locations'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/locations')).data,
  });
  const departmentsQuery = useQuery({
    queryKey: ['structure', 'departments'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/departments')).data,
  });

  const selectedHc = holidayQuery.data?.find((c) => c.id === selectedHcId) ?? holidayQuery.data?.[0] ?? null;

  const createWcMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/admin/working-calendars', {
        method: 'POST',
        body: JSON.stringify({
          name: wcName,
          code: wcCode,
          scheduleType: wcType,
          hoursPerDay: Number(wcHours) || 8,
          cycleLengthDays: Number(wcCycle) || 7,
          isDefault: wcDefault,
          days: wcDays,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['working-calendars'] });
      setWcOpen(false);
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'Failed to create working calendar'),
  });

  const createHcMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/admin/holiday-calendars', {
        method: 'POST',
        body: JSON.stringify({
          name: hcName,
          code: hcCode,
          year: Number(hcYear),
          locationId: hcLocId || null,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['holiday-calendars'] });
      setHcOpen(false);
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'Failed to create holiday calendar'),
  });

  const addHolidayMutation = useMutation({
    mutationFn: async () => {
      if (!selectedHc) return;
      return apiFetch(`/admin/holiday-calendars/${selectedHc.id}/holidays`, {
        method: 'POST',
        body: JSON.stringify({ name: holName, date: holDate, holidayType: holType, isHalfDay: holHalf }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['holiday-calendars'] });
      setAddHolOpen(false);
      setHolName('');
      setHolDate('');
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'Failed to add holiday'),
  });

  const deleteHolidayMutation = useMutation({
    mutationFn: async ({ calId, holId }: { calId: string; holId: string }) =>
      apiFetch(`/admin/holiday-calendars/${calId}/holidays/${holId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['holiday-calendars'] }),
  });

  const importCsvMutation = useMutation({
    mutationFn: async () => {
      if (!selectedHc) throw new Error('Select a holiday calendar');
      return (
        await apiFetch<{
          importedCount: number;
          skippedCount: number;
          errors: Array<{ rowNumber: number; field: string; message: string }>;
        }>(`/admin/holiday-calendars/${selectedHc.id}/import`, {
          method: 'POST',
          body: JSON.stringify({ csvContent: csvText, skipErrors: csvSkipErrors }),
        })
      ).data;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['holiday-calendars'] });
      setCsvResult(res);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'CSV import failed'),
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!assignTarget) return;
      const base =
        assignTarget.kind === 'working'
          ? `/admin/working-calendars/${assignTarget.id}/assign`
          : `/admin/holiday-calendars/${assignTarget.id}/assign`;
      return (
        await apiFetch<{ assignedCount: number }>(base, {
          method: 'POST',
          body: JSON.stringify({
            departmentId: assignDeptId || undefined,
            locationId: assignLocId || undefined,
          }),
        })
      ).data;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['working-calendars'] });
      queryClient.invalidateQueries({ queryKey: ['holiday-calendars'] });
      setAssignTarget(null);
      if (res) setBanner(`Assigned calendar to ${res.assignedCount} employee(s).`);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'Assignment failed'),
  });

  return (
    <div className="space-y-4">
      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <span>{banner}</span>
          <Button variant="ghost" size="sm" onClick={() => setBanner(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button variant={tab === 'working' ? 'primary' : 'outline'} size="sm" onClick={() => setTab('working')}>
            <Clock className="h-4 w-4" />
            Working Calendars
          </Button>
          <Button variant={tab === 'holiday' ? 'primary' : 'outline'} size="sm" onClick={() => setTab('holiday')}>
            <CalendarDays className="h-4 w-4" />
            Holiday Calendars
          </Button>
        </div>
        {tab === 'working' ? (
          <Button
            onClick={() => {
              setErrMsg(null);
              setWcOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New Working Calendar
          </Button>
        ) : (
          <Button
            onClick={() => {
              setErrMsg(null);
              setHcOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New Holiday Calendar
          </Button>
        )}
      </div>

      {tab === 'working' && (
        <div className="grid gap-4 md:grid-cols-2">
          {workingQuery.isLoading ? (
            <LoadingSkeleton rows={4} />
          ) : workingQuery.isError ? (
            <ErrorState message="Failed to load working calendars" onRetry={() => void workingQuery.refetch()} />
          ) : !workingQuery.data?.length ? (
            <EmptyState title="No working calendars" description="Create a weekly or rotating work schedule." />
          ) : (
            workingQuery.data.map((wc) => (
              <Card key={wc.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-slate-900">{wc.name}</h3>
                      {wc.isDefault && <Badge tone="indigo">Default</Badge>}
                    </div>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{wc.code}</span> · {wc.scheduleType} · {wc.hoursPerDay}h/day ·{' '}
                      {wc._count.employees} employees
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setErrMsg(null);
                      setAssignDeptId('');
                      setAssignLocId('');
                      setAssignTarget({ kind: 'working', id: wc.id, name: wc.name });
                    }}
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    Assign
                  </Button>
                </div>
                <div className="grid grid-cols-7 gap-1.5 pt-1 text-center text-xs">
                  {wc.days.slice(0, 7).map((d) => (
                    <div
                      key={d.dayIndex}
                      className={`rounded-lg border px-1 py-1.5 ${
                        d.isWorking
                          ? d.isHalfDay
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      <div className="font-semibold">{DAY_NAMES[d.dayIndex] ?? `D${d.dayIndex + 1}`}</div>
                      <div className="text-[10px]">
                        {d.isWorking ? (d.isHalfDay ? 'Half' : `${d.startTime ?? ''}`) : 'Off'}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {tab === 'holiday' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="p-4 lg:col-span-1 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2">Calendars</h3>
            {holidayQuery.isLoading ? (
              <LoadingSkeleton rows={4} />
            ) : !holidayQuery.data?.length ? (
              <EmptyState title="No holiday calendars" description="Create a calendar for a year or location." />
            ) : (
              holidayQuery.data.map((hc) => (
                <button
                  key={hc.id}
                  type="button"
                  onClick={() => setSelectedHcId(hc.id)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left text-sm cursor-pointer ${
                    selectedHc?.id === hc.id
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-950'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{hc.name}</span>
                    {hc.isDefault && <Badge tone="indigo">Default</Badge>}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {hc.year} · {hc.holidays.length} holidays · {hc._count.employees} employees
                  </div>
                </button>
              ))
            )}
          </Card>

          <Card className="p-5 lg:col-span-2">
            {selectedHc ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {selectedHc.name} ({selectedHc.year})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Code: <span className="font-mono">{selectedHc.code}</span>
                      {selectedHc.location ? ` · Location: ${selectedHc.location.name}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setErrMsg(null);
                        setAssignDeptId('');
                        setAssignLocId('');
                        setAssignTarget({ kind: 'holiday', id: selectedHc.id, name: selectedHc.name });
                      }}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Assign
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setCsvResult(null);
                        setErrMsg(null);
                        setCsvOpen(true);
                      }}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import CSV
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setErrMsg(null);
                        setAddHolOpen(true);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Holiday
                    </Button>
                  </div>
                </div>

                {selectedHc.holidays.length === 0 ? (
                  <EmptyState title="No holidays added" description="Add holidays manually or import a CSV list." />
                ) : (
                  <div className="mt-3 divide-y divide-slate-200">
                    {selectedHc.holidays.map((h) => (
                      <div key={h.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div>
                          <div className="font-medium text-slate-900">{h.name}</div>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono">{h.date.slice(0, 10)}</span>
                            <Badge tone="slate">{h.holidayType}</Badge>
                            {h.isHalfDay && <Badge tone="amber">Half-Day</Badge>}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteHolidayMutation.mutate({ calId: selectedHc.id, holId: h.id })}
                        >
                          <Trash2 className="h-4 w-4 text-rose-600" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <EmptyState title="Select a holiday calendar" description="Choose or create a holiday calendar." />
            )}
          </Card>
        </div>
      )}

      {/* New Working Calendar Modal */}
      <Modal open={wcOpen} title="Create Working Calendar" onClose={() => setWcOpen(false)} maxWidth="max-w-2xl">
        <div className="space-y-4">
          {errMsg && <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errMsg}</div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Code</Label>
              <Input value={wcCode} onChange={(e) => setWcCode(e.target.value.toUpperCase())} placeholder="SHIFT-A" />
            </div>
            <div>
              <Label>Name</Label>
              <Input value={wcName} onChange={(e) => setWcName(e.target.value)} placeholder="Rotating Shift A" />
            </div>
            <div>
              <Label>Schedule Type</Label>
              <Select
                value={wcType}
                onChange={(e) => {
                  const next = e.target.value as ScheduleType;
                  setWcType(next);
                  setWcDays(buildPresetDays(next, Number(wcCycle) || 7));
                }}
              >
                {SCHEDULE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>Hours / Day</Label>
                <Input type="number" value={wcHours} onChange={(e) => setWcHours(e.target.value)} />
              </div>
              <div>
                <Label>Cycle Days</Label>
                <Input
                  type="number"
                  min={1}
                  max={31}
                  value={wcCycle}
                  onChange={(e) => {
                    const c = Math.max(1, Math.min(31, Number(e.target.value) || 7));
                    setWcCycle(String(c));
                    setWcDays(buildPresetDays(wcType, c));
                  }}
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={wcDefault} onChange={(e) => setWcDefault(e.target.checked)} />
            Set as organization default schedule
          </label>

          <div className="space-y-2 max-h-60 overflow-y-auto rounded-lg border border-slate-200 p-3">
            {wcDays.map((d, idx) => (
              <div key={d.dayIndex} className="grid grid-cols-5 items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700">
                  {wcCycle === '7' ? DAY_NAMES[d.dayIndex] : `Cycle Day ${d.dayIndex + 1}`}
                </span>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={d.isWorking}
                    onChange={(e) => {
                      const next = [...wcDays];
                      next[idx] = { ...d, isWorking: e.target.checked };
                      setWcDays(next);
                    }}
                  />
                  Working
                </label>
                <Input
                  className="h-8 text-xs"
                  disabled={!d.isWorking}
                  value={d.startTime ?? ''}
                  placeholder="09:00"
                  onChange={(e) => {
                    const next = [...wcDays];
                    next[idx] = { ...d, startTime: e.target.value || null };
                    setWcDays(next);
                  }}
                />
                <Input
                  className="h-8 text-xs"
                  disabled={!d.isWorking}
                  value={d.endTime ?? ''}
                  placeholder="18:00"
                  onChange={(e) => {
                    const next = [...wcDays];
                    next[idx] = { ...d, endTime: e.target.value || null };
                    setWcDays(next);
                  }}
                />
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!d.isWorking}
                    checked={d.isHalfDay}
                    onChange={(e) => {
                      const next = [...wcDays];
                      next[idx] = { ...d, isHalfDay: e.target.checked };
                      setWcDays(next);
                    }}
                  />
                  Half
                </label>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setWcOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createWcMutation.mutate()} disabled={createWcMutation.isPending}>
              Create Schedule
            </Button>
          </div>
        </div>
      </Modal>

      {/* New Holiday Calendar Modal */}
      <Modal open={hcOpen} title="Create Holiday Calendar" onClose={() => setHcOpen(false)}>
        <div className="space-y-4">
          {errMsg && <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errMsg}</div>}
          <div>
            <Label>Code</Label>
            <Input value={hcCode} onChange={(e) => setHcCode(e.target.value.toUpperCase())} placeholder="IN-BLR" />
          </div>
          <div>
            <Label>Name</Label>
            <Input value={hcName} onChange={(e) => setHcName(e.target.value)} placeholder="India Bangalore Holidays" />
          </div>
          <div>
            <Label>Year</Label>
            <Input type="number" value={hcYear} onChange={(e) => setHcYear(e.target.value)} />
          </div>
          <div>
            <Label>Location (Optional)</Label>
            <Select value={hcLocId} onChange={(e) => setHcLocId(e.target.value)}>
              <option value="">Organization-Wide / Unscoped</option>
              {locationsQuery.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setHcOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createHcMutation.mutate()} disabled={createHcMutation.isPending}>
              Create Calendar
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add Holiday Modal */}
      <Modal open={addHolOpen} title="Add Holiday" onClose={() => setAddHolOpen(false)}>
        <div className="space-y-4">
          {errMsg && <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errMsg}</div>}
          <div>
            <Label>Holiday Name</Label>
            <Input value={holName} onChange={(e) => setHolName(e.target.value)} />
          </div>
          <div>
            <Label>Date</Label>
            <Input type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} />
          </div>
          <div>
            <Label>Holiday Type</Label>
            <Select value={holType} onChange={(e) => setHolType(e.target.value as HolidayType)}>
              {HOLIDAY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={holHalf} onChange={(e) => setHolHalf(e.target.checked)} />
            Half-day holiday
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAddHolOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => addHolidayMutation.mutate()} disabled={addHolidayMutation.isPending}>
              Add Holiday
            </Button>
          </div>
        </div>
      </Modal>

      {/* CSV Import Modal */}
      <Modal open={csvOpen} title="Import Holidays via CSV" onClose={() => setCsvOpen(false)} maxWidth="max-w-xl">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Columns: <code>name,date,holidayType,isHalfDay,description</code> (YYYY-MM-DD dates).
          </p>
          <textarea
            rows={6}
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={csvSkipErrors}
              onChange={(e) => setCsvSkipErrors(e.target.checked)}
            />
            Import valid rows even if invalid rows are present
          </label>
          {csvResult && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-semibold text-slate-900">
                Imported: {csvResult.importedCount} · Skipped duplicates: {csvResult.skippedCount} · Errors:{' '}
                {csvResult.errors.length}
              </div>
              {csvResult.errors.map((e, i) => (
                <div key={i} className="text-rose-700">
                  Row {e.rowNumber} ({e.field}): {e.message}
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCsvOpen(false)}>
              Close
            </Button>
            <Button onClick={() => importCsvMutation.mutate()} disabled={importCsvMutation.isPending}>
              Run Import
            </Button>
          </div>
        </div>
      </Modal>

      {/* Assign Calendar Modal */}
      <Modal
        open={Boolean(assignTarget)}
        title={`Assign ${assignTarget?.name ?? ''}`}
        onClose={() => setAssignTarget(null)}
      >
        <div className="space-y-4">
          {errMsg && <div className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errMsg}</div>}
          <div>
            <Label>Filter by Department (Optional)</Label>
            <Select value={assignDeptId} onChange={(e) => setAssignDeptId(e.target.value)}>
              <option value="">—</option>
              {departmentsQuery.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Filter by Location (Optional)</Label>
            <Select value={assignLocId} onChange={(e) => setAssignLocId(e.target.value)}>
              <option value="">—</option>
              {locationsQuery.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAssignTarget(null)}>
              Cancel
            </Button>
            <Button onClick={() => assignMutation.mutate()} disabled={assignMutation.isPending}>
              Assign Calendar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
