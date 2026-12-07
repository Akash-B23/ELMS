import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Ban, CalendarPlus, Download, Edit3, Eye, FileUp, RotateCcw, Send } from 'lucide-react';
import { HALF_DAY_SESSIONS, LEAVE_APPLICATION_STATUSES } from '@elms/shared';
import { useAuth } from '../auth/AuthContext';
import { ApiClientError, apiDownloadFile, apiFetch, apiUpload } from '../../lib/api-client';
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
  Textarea,
} from '../../components/ui/primitives';

interface LeaveRow {
  id: string;
  referenceNumber: string;
  leaveYear: number;
  startDate: string;
  endDate: string;
  startHalf: string;
  endHalf: string;
  startTime?: string | null;
  endTime?: string | null;
  calendarDays: number;
  workingDays: number;
  weekendDays: number;
  holidayDays: number;
  sandwichDays: number;
  requestedUnits: number;
  deductibleUnits: number;
  reason: string;
  status: string;
  submittedAt: string | null;
  createdAt: string;
  leaveType: { id: string; code: string; name: string; displayColor: string; isPaid: boolean };
  employee: { id: string; employeeId: string; legalName: string };
  days: Array<{ date: string; dayType: string; unitValue: number; hours: number | null }>;
  attachments: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
  history: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    comment: string | null;
    createdAt: string;
    actor?: { officialEmail: string } | null;
  }>;
  comments?: Array<{
    id: string;
    body: string;
    createdAt: string;
    author: { officialEmail: string; employeeProfile?: { legalName: string } | null };
  }>;
  assignments?: Array<{
    id: string;
    stepOrder: number;
    status: string;
    assignedApprover: { officialEmail: string; employeeProfile?: { legalName: string } | null };
    delegatedFrom?: { officialEmail: string; employeeProfile?: { legalName: string } | null } | null;
  }>;
  cancellationRequests?: Array<{
    id: string;
    reason: string;
    status: string;
    reviewComment: string | null;
    createdAt: string;
    reviewedAt: string | null;
  }>;
  modificationRequests?: Array<{
    id: string;
    reason: string;
    status: string;
    reviewComment: string | null;
    createdAt: string;
    originalSnapshotJson: { startDate: string; endDate: string; deductibleUnits: number };
    proposedChangesJson: { startDate: string; endDate: string; deductibleUnits: number };
  }>;
}

interface CalcPreviewResponse {
  valid: boolean;
  deductibleUnits: number;
  workingDays: number;
  sandwichDays: number;
  errors: Array<{ message: string }>;
}

const WITHDRAWABLE_STATUSES = [
  'SUBMITTED',
  'PENDING_APPROVAL',
  'PENDING_MANAGER_APPROVAL',
  'PENDING_HR_REVIEW',
  'PENDING_ADDITIONAL_APPROVAL',
  'PARTIALLY_APPROVED',
];

function statusTone(status: string): 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate' {
  if (status === 'APPROVED') return 'emerald';
  if (status.startsWith('PENDING') || status.startsWith('CANCELLATION')) return 'amber';
  if (status === 'REJECTED' || status === 'REVOKED' || status === 'CANCELLED') return 'rose';
  if (status === 'SUBMITTED') return 'indigo';
  return 'slate';
}

export function MyLeavesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedLeave, setSelectedLeave] = useState<LeaveRow | null>(null);
  const [replyText, setReplyText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [changeModal, setChangeModal] = useState<'withdraw' | 'cancel' | 'modify' | null>(null);
  const [changeReason, setChangeReason] = useState('');
  const [forceCancelApproval, setForceCancelApproval] = useState(false);
  const [modForm, setModForm] = useState({
    startDate: '',
    endDate: '',
    startHalf: 'FULL',
    endHalf: 'FULL',
    startTime: '',
    endTime: '',
  });
  const [modPreview, setModPreview] = useState<CalcPreviewResponse | null>(null);
  const [modPreviewError, setModPreviewError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['my-leaves', page, statusFilter, search],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        sortOrder: 'desc',
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(search ? { search } : {}),
      });
      return apiFetch<LeaveRow[]>(`/leaves?${params.toString()}`);
    },
  });

  const submitDraftMutation = useMutation({
    mutationFn: async (id: string) =>
      apiFetch<LeaveRow>(`/leaves/${id}/submit`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      }),
    onSuccess: async (res) => {
      setSelectedLeave(res.data);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['my-leaves'] });
      await queryClient.invalidateQueries({ queryKey: ['my-balances'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Unable to submit draft');
    },
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: async ({ leaveId, file }: { leaveId: string; file: File }) => {
      const fd = new FormData();
      fd.append('file', file);
      return apiUpload(`/leaves/${leaveId}/attachments`, fd);
    },
    onSuccess: async (_, vars) => {
      const detail = await apiFetch<LeaveRow>(`/leaves/${vars.leaveId}`);
      setSelectedLeave(detail.data);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['my-leaves'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Upload failed');
    },
  });

  const addCommentMutation = useMutation({
    mutationFn: async ({ leaveId, body }: { leaveId: string; body: string }) =>
      apiFetch(`/leaves/${leaveId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      }),
    onSuccess: async (_, vars) => {
      setReplyText('');
      const detail = await apiFetch<LeaveRow>(`/leaves/${vars.leaveId}`);
      setSelectedLeave(detail.data);
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['my-leaves'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Unable to add comment');
    },
  });

  const invalidateLeaveCaches = async () => {
    await queryClient.invalidateQueries({ queryKey: ['my-leaves'] });
    await queryClient.invalidateQueries({ queryKey: ['my-balances'] });
    await queryClient.invalidateQueries({ queryKey: ['balance-ledger'] });
    await queryClient.invalidateQueries({ queryKey: ['dashboard-employee'] });
    await queryClient.invalidateQueries({ queryKey: ['personal-calendar'] });
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  useEffect(() => {
    if (changeModal !== 'modify' || !selectedLeave || !modForm.startDate || !modForm.endDate) return;
    let cancelled = false;
    const run = async () => {
      try {
        const res = await apiFetch<CalcPreviewResponse>('/leaves/calculate-preview', {
          method: 'POST',
          body: JSON.stringify({
            excludeLeaveId: selectedLeave.id,
            leaveTypeId: selectedLeave.leaveType.id,
            startDate: modForm.startDate,
            endDate: modForm.endDate,
            startHalf: modForm.startHalf,
            endHalf: modForm.endHalf,
            startTime: modForm.startHalf === 'HOURLY' ? modForm.startTime || null : null,
            endTime: modForm.startHalf === 'HOURLY' ? modForm.endTime || null : null,
          }),
        });
        if (!cancelled) {
          setModPreview(res.data);
          setModPreviewError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setModPreview(null);
          setModPreviewError(err instanceof ApiClientError ? err.message : 'Preview unavailable');
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [changeModal, selectedLeave, modForm]);

  const withdrawMutation = useMutation({
    mutationFn: async ({ leaveId, reason }: { leaveId: string; reason?: string }) =>
      apiFetch<LeaveRow>(`/leaves/${leaveId}/withdraw`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ reason: reason?.trim() || undefined }),
      }),
    onSuccess: async (res) => {
      setSelectedLeave(res.data);
      setChangeModal(null);
      setChangeReason('');
      setActionError(null);
      setActionSuccess('Leave application withdrawn and any balance reservation released.');
      await invalidateLeaveCaches();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Unable to withdraw leave');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async ({
      leaveId,
      reason,
      mode,
    }: {
      leaveId: string;
      reason: string;
      mode: 'AUTO' | 'REQUEST_APPROVAL';
    }) =>
      apiFetch<LeaveRow>(`/leaves/${leaveId}/cancel`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ reason, mode }),
      }),
    onSuccess: async (res) => {
      setSelectedLeave(res.data);
      setChangeModal(null);
      setChangeReason('');
      setActionError(null);
      setActionSuccess(
        res.data.status === 'CANCELLED'
          ? 'Approved leave cancelled and consumed balance restored via ledger reversal.'
          : 'Cancellation request submitted for approval.',
      );
      await invalidateLeaveCaches();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Unable to cancel leave');
    },
  });

  const modifyMutation = useMutation({
    mutationFn: async ({ leaveId }: { leaveId: string }) =>
      apiFetch(`/leaves/${leaveId}/modify`, {
        method: 'POST',
        body: JSON.stringify({
          startDate: modForm.startDate,
          endDate: modForm.endDate,
          startHalf: modForm.startHalf,
          endHalf: modForm.endHalf,
          startTime: modForm.startHalf === 'HOURLY' ? modForm.startTime || null : null,
          endTime: modForm.startHalf === 'HOURLY' ? modForm.endTime || null : null,
          reason: changeReason.trim(),
        }),
      }),
    onSuccess: async () => {
      if (selectedLeave) {
        const detail = await apiFetch<LeaveRow>(`/leaves/${selectedLeave.id}`);
        setSelectedLeave(detail.data);
      }
      setChangeModal(null);
      setChangeReason('');
      setActionError(null);
      setActionSuccess('Modification request submitted; original leave snapshot preserved until approved.');
      await invalidateLeaveCaches();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Unable to request modification');
    },
  });

  const openChangeModal = (mode: 'withdraw' | 'cancel' | 'modify', leave: LeaveRow) => {
    setActionError(null);
    setActionSuccess(null);
    setChangeReason('');
    setForceCancelApproval(false);
    if (mode === 'modify') {
      setModForm({
        startDate: leave.startDate,
        endDate: leave.endDate,
        startHalf: leave.startHalf,
        endHalf: leave.endHalf,
        startTime: leave.startTime ?? '',
        endTime: leave.endTime ?? '',
      });
      setModPreview(null);
      setModPreviewError(null);
    }
    setChangeModal(mode);
  };

  const items = query.data?.data ?? [];
  const meta = query.data?.meta;

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="w-60"
            placeholder="Search reference or employee..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <Select
            className="w-48"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            {LEAVE_APPLICATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </div>

        <Link to="/leaves/apply">
          <Button>
            <CalendarPlus className="h-4 w-4" />
            Apply Leave
          </Button>
        </Link>
      </Card>

      <Card className="overflow-hidden">
        {query.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : query.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load leave applications" onRetry={() => void query.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No leave applications yet"
            description="Submit your first leave request with live working-day & balance preview."
            action={
              <Link to="/leaves/apply">
                <Button>Apply for Leave</Button>
              </Link>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 font-medium">Leave Type</th>
                    <th className="px-4 py-3 font-medium">Dates</th>
                    <th className="px-4 py-3 font-medium text-right">Units</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                        {row.referenceNumber}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <div className="font-medium text-slate-900">{row.employee.legalName}</div>
                        <div className="font-mono text-slate-400">{row.employee.employeeId}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: row.leaveType.displayColor }}
                          />
                          {row.leaveType.name}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {row.startDate} → {row.endDate}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900">
                        {row.deductibleUnits.toFixed(2)} d
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setActionError(null);
                            setSelectedLeave(row);
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {meta.page} of {meta.totalPages} ({meta.total} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= meta.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Modal
        open={Boolean(selectedLeave)}
        title={selectedLeave ? `Leave ${selectedLeave.referenceNumber}` : 'Leave Detail'}
        onClose={() => setSelectedLeave(null)}
        maxWidth="max-w-2xl"
      >
        {selectedLeave && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-900">{selectedLeave.leaveType.name}</div>
                <div className="font-mono text-xs text-slate-500">
                  {selectedLeave.startDate} to {selectedLeave.endDate} · {selectedLeave.deductibleUnits.toFixed(2)} day(s)
                </div>
              </div>
              <Badge tone={statusTone(selectedLeave.status)}>{selectedLeave.status}</Badge>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">Reason</div>
              <p className="mt-1">{selectedLeave.reason}</p>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Day Breakdown ({selectedLeave.calendarDays} calendar / {selectedLeave.workingDays} working /{' '}
                {selectedLeave.sandwichDays} sandwich)
              </div>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Classification</th>
                      <th className="px-3 py-2 text-right">Units</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedLeave.days.map((d) => (
                      <tr key={d.date}>
                        <td className="px-3 py-1.5 font-mono">{d.date}</td>
                        <td className="px-3 py-1.5">
                          <Badge tone={d.dayType === 'SANDWICH' ? 'amber' : d.dayType === 'WORKING' ? 'indigo' : 'slate'}>
                            {d.dayType}
                          </Badge>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{d.unitValue.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Attachments ({selectedLeave.attachments.length})
                </span>
                {selectedLeave.status === 'DRAFT' && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700">
                    <FileUp className="h-3.5 w-3.5" />
                    Upload Document
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          uploadAttachmentMutation.mutate({ leaveId: selectedLeave.id, file });
                        }
                      }}
                    />
                  </label>
                )}
              </div>
              {selectedLeave.attachments.length === 0 ? (
                <p className="text-xs text-slate-400">No attachments uploaded.</p>
              ) : (
                <div className="space-y-1.5">
                  {selectedLeave.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-slate-800">{att.fileName}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void apiDownloadFile(
                            `/leaves/${selectedLeave.id}/attachments/${att.id}/download`,
                            att.fileName,
                          )
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Audit Timeline
              </div>
              <div className="space-y-1.5">
                {selectedLeave.history.map((h) => (
                  <div key={h.id} className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      <span className="font-semibold text-slate-800">{h.toStatus}</span>
                      {h.comment ? ` — ${h.comment}` : ''}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {selectedLeave.assignments && selectedLeave.assignments.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Approval Routing
                </div>
                <div className="space-y-1.5">
                  {selectedLeave.assignments.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    >
                      <span>
                        Step {a.stepOrder} —{' '}
                        <strong className="text-slate-900">
                          {a.assignedApprover.employeeProfile?.legalName ?? a.assignedApprover.officialEmail}
                        </strong>
                        {a.delegatedFrom && (
                          <span className="text-slate-500">
                            {' '}
                            (delegated from{' '}
                            {a.delegatedFrom.employeeProfile?.legalName ?? a.delegatedFrom.officialEmail})
                          </span>
                        )}
                      </span>
                      <Badge tone={a.status === 'APPROVED' ? 'emerald' : a.status === 'REJECTED' ? 'rose' : 'amber'}>
                        {a.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Comments & Clarifications
              </div>
              {selectedLeave.comments && selectedLeave.comments.length > 0 ? (
                <div className="mb-3 space-y-1.5">
                  {selectedLeave.comments.map((c) => (
                    <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                      <div className="font-semibold text-slate-800">
                        {c.author.employeeProfile?.legalName ?? c.author.officialEmail}{' '}
                        <span className="font-normal text-slate-400">
                          · {new Date(c.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700">{c.body}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mb-2 text-xs text-slate-400">No comments yet.</p>
              )}
              <div className="flex gap-2">
                <Input
                  placeholder="Reply to approver or add note..."
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={addCommentMutation.isPending || !replyText.trim()}
                  onClick={() =>
                    addCommentMutation.mutate({ leaveId: selectedLeave.id, body: replyText.trim() })
                  }
                >
                  Post
                </Button>
              </div>
            </div>

            {selectedLeave.cancellationRequests && selectedLeave.cancellationRequests.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Cancellation Requests
                </div>
                <div className="space-y-1.5">
                  {selectedLeave.cancellationRequests.map((cr) => (
                    <div key={cr.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">{cr.reason}</span>
                        <Badge tone={cr.status === 'APPROVED' ? 'emerald' : cr.status === 'REJECTED' ? 'rose' : 'amber'}>
                          {cr.status}
                        </Badge>
                      </div>
                      {cr.reviewComment && (
                        <div className="mt-1 text-slate-600">Review note: {cr.reviewComment}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedLeave.modificationRequests && selectedLeave.modificationRequests.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Modification Requests
                </div>
                <div className="space-y-1.5">
                  {selectedLeave.modificationRequests.map((mr) => (
                    <div key={mr.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-800">
                          {mr.originalSnapshotJson.startDate} → {mr.originalSnapshotJson.endDate} (
                          {mr.originalSnapshotJson.deductibleUnits}d) ⇒{' '}
                          <strong className="text-indigo-700">
                            {mr.proposedChangesJson.startDate} → {mr.proposedChangesJson.endDate} (
                            {mr.proposedChangesJson.deductibleUnits}d)
                          </strong>
                        </span>
                        <Badge tone={mr.status === 'APPROVED' ? 'emerald' : mr.status === 'REJECTED' ? 'rose' : 'amber'}>
                          {mr.status}
                        </Badge>
                      </div>
                      <div className="mt-1 text-slate-600">Reason: {mr.reason}</div>
                      {mr.reviewComment && (
                        <div className="mt-0.5 text-slate-600">Review note: {mr.reviewComment}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {actionSuccess && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                {actionSuccess}
              </div>
            )}

            {actionError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {actionError}
              </div>
            )}

            {user?.employeeProfile?.id === selectedLeave.employee.id && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
                {selectedLeave.status === 'DRAFT' && (
                  <Button
                    disabled={submitDraftMutation.isPending}
                    onClick={() => submitDraftMutation.mutate(selectedLeave.id)}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {submitDraftMutation.isPending ? 'Submitting...' : 'Submit Draft'}
                  </Button>
                )}

                {WITHDRAWABLE_STATUSES.includes(selectedLeave.status) && (
                  <Button
                    variant="outline"
                    onClick={() => openChangeModal('withdraw', selectedLeave)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Withdraw Request
                  </Button>
                )}

                {selectedLeave.status === 'APPROVED' && (
                  <>
                    <Button
                      variant="outline"
                      disabled={selectedLeave.modificationRequests?.some((m) => m.status === 'PENDING')}
                      onClick={() => openChangeModal('modify', selectedLeave)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Request Modification
                    </Button>
                    <Button
                      variant="danger"
                      disabled={selectedLeave.cancellationRequests?.some((c) => c.status === 'PENDING')}
                      onClick={() => openChangeModal('cancel', selectedLeave)}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Cancel Leave
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(changeModal && selectedLeave)}
        title={
          changeModal === 'withdraw'
            ? `Withdraw ${selectedLeave?.referenceNumber}`
            : changeModal === 'cancel'
              ? `Cancel ${selectedLeave?.referenceNumber}`
              : `Modify Approved Leave ${selectedLeave?.referenceNumber}`
        }
        onClose={() => setChangeModal(null)}
        maxWidth="max-w-lg"
      >
        {selectedLeave && changeModal === 'withdraw' && (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Withdrawing this pending request will cancel pending approval tasks and release any{' '}
              <strong>{selectedLeave.deductibleUnits.toFixed(2)} day(s)</strong> reserved balance.
            </div>
            <div>
              <Label>Reason (optional)</Label>
              <Textarea
                rows={3}
                placeholder="Optional note for your approver..."
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setChangeModal(null)}>
                Keep Request
              </Button>
              <Button
                variant="danger"
                disabled={withdrawMutation.isPending}
                onClick={() =>
                  withdrawMutation.mutate({ leaveId: selectedLeave.id, reason: changeReason })
                }
              >
                {withdrawMutation.isPending ? 'Withdrawing...' : 'Confirm Withdrawal'}
              </Button>
            </div>
          </div>
        )}

        {selectedLeave && changeModal === 'cancel' && (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              Cancelling an approved leave restores{' '}
              <strong>{selectedLeave.deductibleUnits.toFixed(2)} day(s)</strong> via an append-only ledger reversal.
              Future leaves cancel immediately; ongoing or past leaves route to your approver for sign-off.
            </div>
            <div>
              <Label>Cancellation Reason *</Label>
              <Textarea
                rows={3}
                placeholder="Provide reason for cancellation (minimum 3 characters)..."
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={forceCancelApproval}
                onChange={(e) => setForceCancelApproval(e.target.checked)}
              />
              Route cancellation through manager/HR approval even if leave has not started
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setChangeModal(null)}>
                Back
              </Button>
              <Button
                variant="danger"
                disabled={cancelMutation.isPending || changeReason.trim().length < 3}
                onClick={() =>
                  cancelMutation.mutate({
                    leaveId: selectedLeave.id,
                    reason: changeReason.trim(),
                    mode: forceCancelApproval ? 'REQUEST_APPROVAL' : 'AUTO',
                  })
                }
              >
                {cancelMutation.isPending ? 'Processing...' : 'Confirm Cancellation'}
              </Button>
            </div>
          </div>
        )}

        {selectedLeave && changeModal === 'modify' && (
          <div className="space-y-4 text-sm">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              Original approved leave:{' '}
              <span className="font-mono font-semibold text-slate-900">
                {selectedLeave.startDate} → {selectedLeave.endDate} ({selectedLeave.deductibleUnits.toFixed(2)}d)
              </span>
              . Your original dates remain intact until your approver approves the modification.
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Proposed Start Date</Label>
                <Input
                  type="date"
                  value={modForm.startDate}
                  onChange={(e) => setModForm({ ...modForm, startDate: e.target.value })}
                />
              </div>
              <div>
                <Label>Proposed End Date</Label>
                <Input
                  type="date"
                  value={modForm.endDate}
                  onChange={(e) => setModForm({ ...modForm, endDate: e.target.value })}
                />
              </div>
              <div>
                <Label>Start Session</Label>
                <Select
                  value={modForm.startHalf}
                  onChange={(e) => setModForm({ ...modForm, startHalf: e.target.value })}
                >
                  {HALF_DAY_SESSIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>End Session</Label>
                <Select
                  value={modForm.endHalf}
                  onChange={(e) => setModForm({ ...modForm, endHalf: e.target.value })}
                >
                  {HALF_DAY_SESSIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {modPreviewError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {modPreviewError}
              </div>
            )}

            {modPreview && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                Projected calculation:{' '}
                <strong className="font-mono">{modPreview.deductibleUnits.toFixed(2)} day(s)</strong> (working:{' '}
                {modPreview.workingDays}, sandwich: {modPreview.sandwichDays})
                {!modPreview.valid && modPreview.errors[0] && (
                  <div className="mt-1 text-rose-700 font-medium">{modPreview.errors[0].message}</div>
                )}
              </div>
            )}

            <div>
              <Label>Modification Reason *</Label>
              <Textarea
                rows={3}
                placeholder="Explain why the approved dates need to change..."
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setChangeModal(null)}>
                Cancel
              </Button>
              <Button
                disabled={modifyMutation.isPending || changeReason.trim().length < 3 || (modPreview ? !modPreview.valid : false)}
                onClick={() => modifyMutation.mutate({ leaveId: selectedLeave.id })}
              >
                {modifyMutation.isPending ? 'Submitting...' : 'Submit Modification Request'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
