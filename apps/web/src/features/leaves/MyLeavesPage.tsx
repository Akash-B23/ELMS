import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarPlus, Download, Eye, FileUp, Send } from 'lucide-react';
import { LEAVE_APPLICATION_STATUSES } from '@elms/shared';
import { ApiClientError, apiDownloadFile, apiFetch, apiUpload } from '../../lib/api-client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
} from '../../components/ui/primitives';

interface LeaveRow {
  id: string;
  referenceNumber: string;
  leaveYear: number;
  startDate: string;
  endDate: string;
  startHalf: string;
  endHalf: string;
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
}

function statusTone(status: string): 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate' {
  if (status === 'APPROVED') return 'emerald';
  if (status.startsWith('PENDING') || status === 'CANCELLATION_REQUESTED') return 'amber';
  if (status === 'REJECTED' || status === 'REVOKED') return 'rose';
  if (status === 'SUBMITTED') return 'indigo';
  return 'slate';
}

export function MyLeavesPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedLeave, setSelectedLeave] = useState<LeaveRow | null>(null);
  const [replyText, setReplyText] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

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

            {actionError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {actionError}
              </div>
            )}

            {selectedLeave.status === 'DRAFT' && (
              <div className="flex justify-end border-t border-slate-200 pt-3">
                <Button
                  disabled={submitDraftMutation.isPending}
                  onClick={() => submitDraftMutation.mutate(selectedLeave.id)}
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitDraftMutation.isPending ? 'Submitting...' : 'Submit Draft'}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
