import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Clock,
  FileUp,
  Info,
  Paperclip,
} from 'lucide-react';
import { ApiClientError, apiFetch, apiUpload } from '../../lib/api-client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingSkeleton,
  Select,
} from '../../components/ui/primitives';

interface BalanceItem {
  leaveTypeId: string;
  leaveYear: number;
  availableBalance: number;
  pendingReserved: number;
  consumed: number;
  leaveType: {
    id: string;
    code: string;
    name: string;
    displayColor: string;
    category: string;
    isPaid: boolean;
    allowHalfDay: boolean;
    allowHourly: boolean;
    allowNegativeBalance: boolean;
    allowBackdated: boolean;
    attachmentRequired: boolean;
    attachmentThresholdDays: number | null;
  };
  policyRule: {
    annualEntitlement: number;
    minDuration: number;
    maxDuration: number | null;
    advanceNoticeDays: number;
    probationEligible: boolean;
    maxNegativeBalance: number;
    pendingStrategy: string;
  } | null;
}

interface BalancesResponse {
  employeeId: string;
  timezone: string;
  leaveYear: number;
  policyName: string | null;
  policyVersionNumber: number | null;
  balances: BalanceItem[];
}

interface PreviewDay {
  date: string;
  dayType: 'WORKING' | 'WEEKEND' | 'HOLIDAY' | 'SANDWICH';
  unitValue: number;
  isHalfDay: boolean;
  hours: number | null;
  holidayName: string | null;
}

interface CalculationPreview {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
  warnings: string[];
  timezone: string;
  leaveYear: number;
  calendarDays: number;
  workingDays: number;
  weekendDays: number;
  holidayDays: number;
  sandwichDays: number;
  requestedUnits: number;
  deductibleUnits: number;
  attachmentRequiredForRequest: boolean;
  availableBalanceBefore: number;
  projectedBalanceAfter: number;
  policyName: string;
  policyVersionNumber: number;
  pendingStrategy: string;
  days: PreviewDay[];
}

function dayBadgeTone(dayType: PreviewDay['dayType']): 'indigo' | 'slate' | 'emerald' | 'amber' {
  switch (dayType) {
    case 'WORKING':
      return 'indigo';
    case 'HOLIDAY':
      return 'emerald';
    case 'SANDWICH':
      return 'amber';
    default:
      return 'slate';
  }
}

export function ApplyLeavePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const balancesQuery = useQuery({
    queryKey: ['my-balances'],
    queryFn: async () => (await apiFetch<BalancesResponse>('/balances/me')).data,
  });

  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [startHalf, setStartHalf] = useState<'FULL' | 'FIRST_HALF' | 'SECOND_HALF' | 'HOURLY'>('FULL');
  const [endHalf, setEndHalf] = useState<'FULL' | 'FIRST_HALF' | 'SECOND_HALF' | 'HOURLY'>('FULL');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('13:00');
  const [reason, setReason] = useState('');
  const [handoverNotes, setHandoverNotes] = useState('');
  const [contactDetails, setContactDetails] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const availableTypes = balancesQuery.data?.balances ?? [];
  const effectiveLeaveTypeId = leaveTypeId || availableTypes[0]?.leaveTypeId || '';
  const selectedBalance = useMemo(
    () => availableTypes.find((b) => b.leaveTypeId === effectiveLeaveTypeId) ?? null,
    [availableTypes, effectiveLeaveTypeId],
  );

  const isSingleDay = Boolean(startDate && endDate && startDate === endDate);
  const effectiveEndHalf = isSingleDay ? startHalf : endHalf;

  const canPreview = Boolean(effectiveLeaveTypeId && startDate && endDate && startDate <= endDate);

  const previewQuery = useQuery({
    queryKey: [
      'leave-preview',
      effectiveLeaveTypeId,
      startDate,
      endDate,
      startHalf,
      effectiveEndHalf,
      startTime,
      endTime,
    ],
    enabled: canPreview,
    queryFn: async () => {
      const res = await apiFetch<CalculationPreview>('/leaves/calculate-preview', {
        method: 'POST',
        body: JSON.stringify({
          leaveTypeId: effectiveLeaveTypeId,
          startDate,
          endDate,
          startHalf,
          endHalf: effectiveEndHalf,
          ...(startHalf === 'HOURLY' ? { startTime, endTime } : {}),
        }),
      });
      return res.data;
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (submitImmediately: boolean) => {
      setSubmitError(null);
      const idempotencyKey = crypto.randomUUID();
      const needsDraftFirst = submitImmediately && Boolean(attachmentFile);

      const created = await apiFetch<{ id: string; referenceNumber: string }>('/leaves', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          leaveTypeId: effectiveLeaveTypeId,
          startDate,
          endDate,
          startHalf,
          endHalf: effectiveEndHalf,
          ...(startHalf === 'HOURLY' ? { startTime, endTime } : {}),
          reason,
          handoverNotes: handoverNotes || null,
          contactDetails: contactDetails || null,
          submitImmediately: needsDraftFirst ? false : submitImmediately,
        }),
      });

      if (attachmentFile) {
        const fd = new FormData();
        fd.append('file', attachmentFile);
        await apiUpload(`/leaves/${created.data.id}/attachments`, fd);
      }

      if (needsDraftFirst) {
        await apiFetch(`/leaves/${created.data.id}/submit`, {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
        });
      }

      return created.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['my-balances'] });
      await queryClient.invalidateQueries({ queryKey: ['my-leaves'] });
      navigate('/leaves');
    },
    onError: (err) => {
      setSubmitError(err instanceof ApiClientError ? err.message : 'Unable to submit leave request');
    },
  });

  if (balancesQuery.isLoading) {
    return <LoadingSkeleton rows={8} />;
  }

  if (balancesQuery.isError) {
    return (
      <ErrorState
        message="Unable to load your leave balances and policy configuration."
        onRetry={() => void balancesQuery.refetch()}
      />
    );
  }

  if (!availableTypes.length) {
    return (
      <Card>
        <EmptyState
          title="No leave types configured"
          description="Your profile does not have an active leave policy assigned yet. Please contact HR."
        />
      </Card>
    );
  }

  const preview = previewQuery.data;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Form Column */}
      <div className="space-y-6 lg:col-span-7">
        <Card className="p-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <CalendarPlus className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Apply for Leave</h2>
                <p className="text-xs text-slate-500">
                  Policy: {balancesQuery.data?.policyName ?? 'Assigned'} (v
                  {balancesQuery.data?.policyVersionNumber ?? 1}) · TZ:{' '}
                  <span className="font-mono">{balancesQuery.data?.timezone}</span>
                </p>
              </div>
            </div>
          </div>

          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submitMutation.mutate(true);
            }}
          >
            <div>
              <Label htmlFor="leaveType">Leave Type</Label>
              <Select
                id="leaveType"
                value={effectiveLeaveTypeId}
                onChange={(e) => {
                  setLeaveTypeId(e.target.value);
                  setStartHalf('FULL');
                  setEndHalf('FULL');
                }}
              >
                {availableTypes.map((b) => (
                  <option key={b.leaveTypeId} value={b.leaveTypeId}>
                    {b.leaveType.name} ({b.leaveType.code}) — Available: {b.availableBalance.toFixed(2)} days
                  </option>
                ))}
              </Select>
              {selectedBalance && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <Badge tone={selectedBalance.leaveType.isPaid ? 'indigo' : 'slate'}>
                    {selectedBalance.leaveType.isPaid ? 'Paid' : 'Unpaid'}
                  </Badge>
                  {selectedBalance.leaveType.allowHalfDay && <Badge tone="slate">Half-Day OK</Badge>}
                  {selectedBalance.leaveType.allowHourly && <Badge tone="slate">Hourly OK</Badge>}
                  {selectedBalance.policyRule && selectedBalance.policyRule.advanceNoticeDays > 0 && (
                    <Badge tone="amber">
                      {selectedBalance.policyRule.advanceNoticeDays}d advance notice
                    </Badge>
                  )}
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="startDate">Start Date</Label>
                <Input
                  id="startDate"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const v = e.target.value;
                    setStartDate(v);
                    if (!endDate || endDate < v) setEndDate(v);
                  }}
                  required
                />
              </div>
              <div>
                <Label htmlFor="endDate">End Date</Label>
                <Input
                  id="endDate"
                  type="date"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="startHalf">
                  {isSingleDay ? 'Duration / Session' : 'Start Day Session'}
                </Label>
                <Select
                  id="startHalf"
                  value={startHalf}
                  onChange={(e) => setStartHalf(e.target.value as typeof startHalf)}
                >
                  <option value="FULL">Full Day</option>
                  {selectedBalance?.leaveType.allowHalfDay && isSingleDay && (
                    <option value="FIRST_HALF">First Half (0.5d)</option>
                  )}
                  {selectedBalance?.leaveType.allowHalfDay && (
                    <option value="SECOND_HALF">Second Half (0.5d)</option>
                  )}
                  {selectedBalance?.leaveType.allowHourly && isSingleDay && (
                    <option value="HOURLY">Hourly (Specific Window)</option>
                  )}
                </Select>
              </div>

              {!isSingleDay && (
                <div>
                  <Label htmlFor="endHalf">End Day Session</Label>
                  <Select
                    id="endHalf"
                    value={endHalf}
                    onChange={(e) => setEndHalf(e.target.value as typeof endHalf)}
                  >
                    <option value="FULL">Full Day</option>
                    {selectedBalance?.leaveType.allowHalfDay && (
                      <option value="FIRST_HALF">First Half (0.5d)</option>
                    )}
                  </Select>
                </div>
              )}
            </div>

            {startHalf === 'HOURLY' && isSingleDay && (
              <div className="grid gap-4 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="startTime">Start Time (Local)</Label>
                  <Input
                    id="startTime"
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="endTime">End Time (Local)</Label>
                  <Input
                    id="endTime"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <Label htmlFor="reason">Reason for Leave</Label>
              <textarea
                id="reason"
                rows={3}
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly describe the reason for your absence..."
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="handoverNotes">Handover Notes (Optional)</Label>
                <Input
                  id="handoverNotes"
                  value={handoverNotes}
                  onChange={(e) => setHandoverNotes(e.target.value)}
                  placeholder="Coverage / delegation instructions"
                />
              </div>
              <div>
                <Label htmlFor="contactDetails">Emergency Contact (Optional)</Label>
                <Input
                  id="contactDetails"
                  value={contactDetails}
                  onChange={(e) => setContactDetails(e.target.value)}
                  placeholder="Phone or backup email"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="attachment">
                Supporting Document{' '}
                {preview?.attachmentRequiredForRequest ? (
                  <span className="text-rose-600">* Required by policy</span>
                ) : (
                  <span className="font-normal text-slate-400">(Optional · PDF/PNG/JPEG/WEBP, max 5 MB)</span>
                )}
              </Label>
              <label
                htmlFor="attachment"
                className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm hover:border-indigo-400 hover:bg-indigo-50/30"
              >
                <span className="flex items-center gap-2 text-slate-600">
                  <FileUp className="h-4 w-4 text-slate-400" />
                  {attachmentFile ? attachmentFile.name : 'Choose supporting document...'}
                </span>
                {attachmentFile && (
                  <span className="font-mono text-xs text-slate-500">
                    {(attachmentFile.size / 1024).toFixed(1)} KB
                  </span>
                )}
              </label>
              <input
                id="attachment"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                className="sr-only"
                onChange={(e) => setAttachmentFile(e.target.files?.[0] ?? null)}
              />
            </div>

            {submitError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
                {submitError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={!canPreview || !reason.trim() || submitMutation.isPending}
                onClick={() => submitMutation.mutate(false)}
              >
                Save as Draft
              </Button>
              <Button
                type="submit"
                disabled={
                  !canPreview ||
                  !reason.trim() ||
                  submitMutation.isPending ||
                  (preview ? !preview.valid : false) ||
                  (preview?.attachmentRequiredForRequest && !attachmentFile)
                }
              >
                {submitMutation.isPending ? 'Submitting...' : 'Submit Leave Request'}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Live Calculation Preview Column */}
      <div className="space-y-4 lg:col-span-5">
        <Card className="p-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Live Calculation Preview</h3>
            {preview && (
              <Badge tone={preview.valid ? 'emerald' : 'rose'}>
                {preview.valid ? 'Eligible' : 'Blocked'}
              </Badge>
            )}
          </div>

          {!canPreview ? (
            <div className="py-10 text-center text-sm text-slate-500">
              <Clock className="mx-auto mb-2 h-6 w-6 text-slate-300" />
              Select leave type and valid dates to calculate working days, holidays, sandwich rules, and balance impact.
            </div>
          ) : previewQuery.isLoading ? (
            <LoadingSkeleton rows={5} />
          ) : previewQuery.isError ? (
            <div className="mt-4">
              <ErrorState
                message={
                  previewQuery.error instanceof ApiClientError
                    ? previewQuery.error.message
                    : 'Unable to calculate leave preview'
                }
                onRetry={() => void previewQuery.refetch()}
              />
            </div>
          ) : preview ? (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Requested Units</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-slate-900">
                    {preview.requestedUnits.toFixed(2)} d
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500">Balance Impact</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    {preview.availableBalanceBefore.toFixed(2)} →{' '}
                    <span
                      className={
                        preview.projectedBalanceAfter < 0 ? 'text-rose-600' : 'text-emerald-700'
                      }
                    >
                      {preview.projectedBalanceAfter.toFixed(2)} d
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] text-slate-500">Calendar</div>
                  <div className="font-mono text-sm font-semibold text-slate-800">{preview.calendarDays}</div>
                </div>
                <div className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] text-slate-500">Working</div>
                  <div className="font-mono text-sm font-semibold text-indigo-700">
                    {preview.workingDays}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] text-slate-500">Off / Hol</div>
                  <div className="font-mono text-sm font-semibold text-slate-600">
                    {preview.weekendDays + preview.holidayDays}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-2">
                  <div className="text-[11px] text-slate-500">Sandwich</div>
                  <div
                    className={`font-mono text-sm font-semibold ${
                      preview.sandwichDays > 0 ? 'text-amber-700' : 'text-slate-600'
                    }`}
                  >
                    {preview.sandwichDays}
                  </div>
                </div>
              </div>

              {preview.errors.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  {preview.errors.map((err, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                      <span>{err.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {preview.warnings.length > 0 && (
                <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {preview.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {preview.valid && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Strategy: <span className="font-mono font-semibold">{preview.pendingStrategy}</span>
                    {preview.attachmentRequiredForRequest && (
                      <span className="ml-1.5 inline-flex items-center gap-1 font-medium">
                        · <Paperclip className="h-3 w-3" /> Attachment required
                      </span>
                    )}
                  </span>
                </div>
              )}

              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Classification</th>
                      <th className="px-3 py-2 font-medium text-right">Units</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.days.map((d) => (
                      <tr key={d.date}>
                        <td className="px-3 py-2 font-mono text-slate-700">{d.date}</td>
                        <td className="px-3 py-2">
                          <Badge tone={dayBadgeTone(d.dayType)}>{d.dayType}</Badge>
                          {d.holidayName && (
                            <span className="ml-1.5 text-[11px] text-slate-500">{d.holidayName}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800">
                          {d.unitValue.toFixed(2)}
                          {d.hours !== null ? ` (${d.hours}h)` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
