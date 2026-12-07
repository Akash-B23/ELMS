import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  MessageSquareMore,
  RefreshCw,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { PERMISSIONS } from '@elms/shared';
import { ApiClientError, apiDownloadFile, apiFetch } from '../../lib/api-client';
import { useAuth } from '../auth/AuthContext';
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

interface ApprovalAssignmentItem {
  id: string;
  stepOrder: number;
  status: string;
  dueAt: string | null;
  createdAt: string;
  isOverdue: boolean;
  assignedApprover: {
    id: string;
    officialEmail: string;
    employeeProfile?: { legalName: string; employeeId: string } | null;
  };
  delegatedFrom?: {
    id: string;
    officialEmail: string;
    employeeProfile?: { legalName: string; employeeId: string } | null;
  } | null;
  leaveApplication: {
    id: string;
    referenceNumber: string;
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
    status: string;
    currentStep: number;
    reason: string;
    employee: {
      id: string;
      employeeId: string;
      legalName: string;
      officialEmail: string;
      department?: { name: string; code: string } | null;
      location?: { name: string; code: string } | null;
    };
    leaveType: { id: string; code: string; name: string; displayColor: string; isPaid: boolean };
    days: Array<{ date: string; dayType: string; unitValue: number }>;
    attachments: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
    comments: Array<{
      id: string;
      body: string;
      createdAt: string;
      author: { officialEmail: string; employeeProfile?: { legalName: string } | null };
    }>;
    history: Array<{
      id: string;
      fromStatus: string | null;
      toStatus: string;
      comment: string | null;
      createdAt: string;
      actor?: { officialEmail: string } | null;
    }>;
  };
}

interface ApprovalHistoryItem {
  id: string;
  action: string;
  comment: string | null;
  createdAt: string;
  actor: { officialEmail: string; employeeProfile?: { legalName: string } | null };
  leaveApplication: {
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
    leaveType: { name: string; displayColor: string };
    employee: { legalName: string; employeeId: string };
  };
}

interface ApproverUser {
  userId: string;
  officialEmail: string;
  legalName: string;
  employeeId: string | null;
  departmentName: string | null;
}

interface ModificationRequestItem {
  id: string;
  reason: string;
  status: string;
  createdAt: string;
  originalSnapshotJson: {
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    leaveTypeName: string;
  };
  proposedChangesJson: {
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    leaveTypeName: string;
  };
  leaveApplication: {
    id: string;
    referenceNumber: string;
    leaveType: { id: string; code: string; name: string; displayColor: string };
    employee: {
      id: string;
      employeeId: string;
      legalName: string;
      department?: { name: string } | null;
    };
  };
}

function formatDueText(dueAt: string | null, isOverdue: boolean) {
  if (!dueAt) return 'No SLA';
  const diffHours = Math.round((new Date(dueAt).getTime() - Date.now()) / 3_600_000);
  if (isOverdue || diffHours <= 0) return `Overdue (${Math.abs(diffHours)}h)`;
  return `Due in ${diffHours}h`;
}

export function PendingApprovalsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canReassign = hasPermission(PERMISSIONS.LEAVE_REASSIGN_APPROVAL);

  const [tab, setTab] = useState<'pending' | 'modifications' | 'history'>('pending');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [includeAll, setIncludeAll] = useState(false);

  const [selected, setSelected] = useState<ApprovalAssignmentItem | null>(null);
  const [modalMode, setModalMode] = useState<'detail' | 'approve' | 'reject' | 'request-info' | 'reassign'>('detail');
  const [commentText, setCommentText] = useState('');
  const [newApproverUserId, setNewApproverUserId] = useState('');
  const [modRejectTarget, setModRejectTarget] = useState<ModificationRequestItem | null>(null);
  const [modRejectReason, setModRejectReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const pendingQuery = useQuery({
    queryKey: ['approvals', 'pending', page, search, includeAll],
    enabled: tab === 'pending',
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        ...(includeAll ? { includeAll: 'true' } : {}),
        ...(search ? { search } : {}),
      });
      return apiFetch<ApprovalAssignmentItem[]>(`/approvals/pending?${params.toString()}`);
    },
  });

  const historyQuery = useQuery({
    queryKey: ['approvals', 'history', page, search, includeAll],
    enabled: tab === 'history',
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        ...(includeAll ? { includeAll: 'true' } : {}),
        ...(search ? { search } : {}),
      });
      return apiFetch<ApprovalHistoryItem[]>(`/approvals/history?${params.toString()}`);
    },
  });

  const modificationsQuery = useQuery({
    queryKey: ['approvals', 'modifications'],
    enabled: tab === 'modifications',
    queryFn: async () => (await apiFetch<ModificationRequestItem[]>('/approvals/modifications')).data,
  });

  const modDecisionMutation = useMutation({
    mutationFn: async ({
      requestId,
      mode,
      reason,
    }: {
      requestId: string;
      mode: 'approve' | 'reject';
      reason?: string;
    }) =>
      apiFetch(`/approvals/modifications/${requestId}/${mode}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(mode === 'reject' ? { reason } : {}),
      }),
    onSuccess: async (_, vars) => {
      setModRejectTarget(null);
      setModRejectReason('');
      setFeedback({
        type: 'ok',
        msg:
          vars.mode === 'approve'
            ? 'Modification approved: leave dates and balance ledger updated atomically.'
            : 'Modification request rejected; original approved leave preserved.',
      });
      await refreshApprovals();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to process modification request',
      });
    },
  });

  const approversQuery = useQuery({
    queryKey: ['approvals', 'approvers'],
    enabled: canReassign,
    queryFn: async () => (await apiFetch<ApproverUser[]>('/approvals/approvers')).data,
  });

  const refreshApprovals = async () => {
    await queryClient.invalidateQueries({ queryKey: ['approvals'] });
    await queryClient.invalidateQueries({ queryKey: ['team-overview'] });
  };

  const decisionMutation = useMutation({
    mutationFn: async ({
      assignmentId,
      mode,
      text,
    }: {
      assignmentId: string;
      mode: 'approve' | 'reject' | 'request-info';
      text: string;
    }) => {
      const body =
        mode === 'reject'
          ? { reason: text }
          : mode === 'request-info'
            ? { comment: text }
            : text.trim()
              ? { comment: text.trim() }
              : {};
      return apiFetch<{ leaveStatus?: string }>(`/approvals/${assignmentId}/${mode}`, {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(body),
      });
    },
    onSuccess: async (_, vars) => {
      setSelected(null);
      setCommentText('');
      const label =
        vars.mode === 'approve'
          ? 'Leave application approved.'
          : vars.mode === 'reject'
            ? 'Leave application rejected and reserved balance released.'
            : 'Information request sent to employee.';
      setFeedback({ type: 'ok', msg: label });
      await refreshApprovals();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to process approval decision',
      });
    },
  });

  const reassignMutation = useMutation({
    mutationFn: async ({
      assignmentId,
      targetUserId,
      reason,
    }: {
      assignmentId: string;
      targetUserId: string;
      reason: string;
    }) =>
      apiFetch(`/approvals/${assignmentId}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ newApproverUserId: targetUserId, reason }),
      }),
    onSuccess: async () => {
      setSelected(null);
      setCommentText('');
      setNewApproverUserId('');
      setFeedback({ type: 'ok', msg: 'Approval assignment reassigned while preserving audit history.' });
      await refreshApprovals();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to reassign approval',
      });
    },
  });

  const escalateMutation = useMutation({
    mutationFn: async () => apiFetch<{ escalatedCount: number; autoApprovedCount: number }>('/approvals/jobs/escalate', { method: 'POST' }),
    onSuccess: async (res) => {
      setFeedback({
        type: 'ok',
        msg: `SLA check completed: ${res.data.escalatedCount} escalated, ${res.data.autoApprovedCount} auto-approved.`,
      });
      await refreshApprovals();
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'SLA escalation check failed',
      });
    },
  });

  const openActionModal = (
    item: ApprovalAssignmentItem,
    mode: 'detail' | 'approve' | 'reject' | 'request-info' | 'reassign',
  ) => {
    setSelected(item);
    setModalMode(mode);
    setCommentText('');
    setNewApproverUserId('');
    setFeedback(null);
  };

  const pendingItems = pendingQuery.data?.data ?? [];
  const pendingMeta = pendingQuery.data?.meta;
  const historyItems = historyQuery.data?.data ?? [];
  const historyMeta = historyQuery.data?.meta;

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={tab === 'pending' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setTab('pending');
              setPage(1);
            }}
          >
            Pending Queue
          </Button>
          <Button
            variant={tab === 'modifications' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setTab('modifications');
              setPage(1);
            }}
          >
            Modifications
          </Button>
          <Button
            variant={tab === 'history' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setTab('history');
              setPage(1);
            }}
          >
            Action History
          </Button>
          <Input
            className="w-60"
            placeholder="Search reference or employee..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          {canReassign && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 ml-2">
              <input
                type="checkbox"
                checked={includeAll}
                onChange={(e) => {
                  setIncludeAll(e.target.checked);
                  setPage(1);
                }}
              />
              Show All Organization Queue
            </label>
          )}
        </div>

        {canReassign && (
          <Button
            variant="outline"
            size="sm"
            disabled={escalateMutation.isPending}
            onClick={() => escalateMutation.mutate()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {escalateMutation.isPending ? 'Checking SLA...' : 'Run SLA Escalation Check'}
          </Button>
        )}
      </Card>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {tab === 'pending' ? (
        <Card className="overflow-hidden">
          {pendingQuery.isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : pendingQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load pending approvals"
                onRetry={() => void pendingQuery.refetch()}
              />
            </div>
          ) : pendingItems.length === 0 ? (
            <EmptyState
              title="All caught up — no pending approvals"
              description="Leave requests routed to you or delegated to you will appear here."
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
                      <th className="px-4 py-3 font-medium">Dates & Units</th>
                      <th className="px-4 py-3 font-medium">Step & SLA</th>
                      <th className="px-4 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pendingItems.map((item) => {
                      const lv = item.leaveApplication;
                      return (
                        <tr key={item.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {lv.referenceNumber}
                            </div>
                            {lv.status === 'CANCELLATION_PENDING_APPROVAL' && (
                              <Badge tone="rose" className="mt-1">
                                Cancellation Request
                              </Badge>
                            )}
                            {item.delegatedFrom && (
                              <Badge tone="indigo" className="mt-1">
                                Delegated from{' '}
                                {item.delegatedFrom.employeeProfile?.legalName ??
                                  item.delegatedFrom.officialEmail}
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="font-medium text-slate-900">{lv.employee.legalName}</div>
                            <div className="text-slate-500">
                              <span className="font-mono">{lv.employee.employeeId}</span> ·{' '}
                              {lv.employee.department?.name ?? '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-800">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: lv.leaveType.displayColor }}
                              />
                              {lv.leaveType.name}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            <div>
                              {lv.startDate} → {lv.endDate}
                            </div>
                            <div className="text-slate-500">{lv.deductibleUnits.toFixed(2)} day(s)</div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <Badge tone="amber">Step {item.stepOrder}</Badge>
                            <div
                              className={`mt-1 inline-flex items-center gap-1 font-mono text-[11px] ${
                                item.isOverdue ? 'font-semibold text-rose-600' : 'text-slate-500'
                              }`}
                            >
                              {item.isOverdue ? (
                                <AlertTriangle className="h-3 w-3" />
                              ) : (
                                <Clock className="h-3 w-3" />
                              )}
                              {formatDueText(item.dueAt, item.isOverdue)}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openActionModal(item, 'detail')}
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Review
                              </Button>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => openActionModal(item, 'approve')}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => openActionModal(item, 'reject')}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </Button>
                              {canReassign && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openActionModal(item, 'reassign')}
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  Reassign
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {pendingMeta && pendingMeta.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page {pendingMeta.page} of {pendingMeta.totalPages} ({pendingMeta.total} total)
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
                      disabled={page >= pendingMeta.totalPages}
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
      ) : tab === 'modifications' ? (
        <Card className="overflow-hidden">
          {modificationsQuery.isLoading ? (
            <LoadingSkeleton rows={5} />
          ) : modificationsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load modification requests"
                onRetry={() => void modificationsQuery.refetch()}
              />
            </div>
          ) : (modificationsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title="No pending modification requests"
              description="Approved leave change requests from employees in your scope appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 font-medium">Original</th>
                    <th className="px-4 py-3 font-medium">Proposed</th>
                    <th className="px-4 py-3 font-medium">Reason</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(modificationsQuery.data ?? []).map((mr) => (
                    <tr key={mr.id} className="hover:bg-slate-50 text-xs">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                        {mr.leaveApplication.referenceNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{mr.leaveApplication.employee.legalName}</div>
                        <div className="font-mono text-slate-400">{mr.leaveApplication.employee.employeeId}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        <div>
                          {mr.originalSnapshotJson.startDate} → {mr.originalSnapshotJson.endDate}
                        </div>
                        <div>{mr.originalSnapshotJson.deductibleUnits.toFixed(2)} d</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-indigo-700 font-semibold">
                        <div>
                          {mr.proposedChangesJson.startDate} → {mr.proposedChangesJson.endDate}
                        </div>
                        <div>{mr.proposedChangesJson.deductibleUnits.toFixed(2)} d</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 max-w-xs">{mr.reason}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={modDecisionMutation.isPending}
                            onClick={() =>
                              modDecisionMutation.mutate({ requestId: mr.id, mode: 'approve' })
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={modDecisionMutation.isPending}
                            onClick={() => {
                              setModRejectTarget(mr);
                              setModRejectReason('');
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Modal
            open={Boolean(modRejectTarget)}
            title={`Reject Modification — ${modRejectTarget?.leaveApplication.referenceNumber ?? ''}`}
            onClose={() => setModRejectTarget(null)}
          >
            {modRejectTarget && (
              <div className="space-y-4 text-sm">
                <p className="text-xs text-slate-600">
                  Rejecting keeps the original approved dates (
                  <span className="font-mono">
                    {modRejectTarget.originalSnapshotJson.startDate} →{' '}
                    {modRejectTarget.originalSnapshotJson.endDate}
                  </span>
                  ) intact.
                </p>
                <div>
                  <Label>Rejection Reason *</Label>
                  <Input
                    placeholder="Reason for rejecting modification..."
                    value={modRejectReason}
                    onChange={(e) => setModRejectReason(e.target.value)}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setModRejectTarget(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    disabled={modDecisionMutation.isPending || modRejectReason.trim().length < 3}
                    onClick={() =>
                      modDecisionMutation.mutate({
                        requestId: modRejectTarget.id,
                        mode: 'reject',
                        reason: modRejectReason.trim(),
                      })
                    }
                  >
                    Confirm Reject
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {historyQuery.isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : historyQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load approval action history"
                onRetry={() => void historyQuery.refetch()}
              />
            </div>
          ) : historyItems.length === 0 ? (
            <EmptyState
              title="No approval actions recorded yet"
              description="Your past approve, reject, request-info, and reassignment decisions will appear here."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Reference</th>
                      <th className="px-4 py-3 font-medium">Employee</th>
                      <th className="px-4 py-3 font-medium">Leave</th>
                      <th className="px-4 py-3 font-medium">Action</th>
                      <th className="px-4 py-3 font-medium">Comment</th>
                      <th className="px-4 py-3 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {historyItems.map((h) => (
                      <tr key={h.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                          {h.leaveApplication.referenceNumber}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium text-slate-900">
                            {h.leaveApplication.employee.legalName}
                          </div>
                          <div className="font-mono text-slate-400">
                            {h.leaveApplication.employee.employeeId}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div>{h.leaveApplication.leaveType.name}</div>
                          <div className="font-mono text-slate-500">
                            {h.leaveApplication.startDate} → {h.leaveApplication.endDate} (
                            {h.leaveApplication.deductibleUnits}d)
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              h.action === 'APPROVE'
                                ? 'emerald'
                                : h.action === 'REJECT'
                                  ? 'rose'
                                  : 'amber'
                            }
                          >
                            {h.action}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                          {h.comment || '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500">
                          {new Date(h.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {historyMeta && historyMeta.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page {historyMeta.page} of {historyMeta.totalPages} ({historyMeta.total} total)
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
                      disabled={page >= historyMeta.totalPages}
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
      )}

      {/* Decision & Review Modal */}
      <Modal
        open={Boolean(selected)}
        title={
          selected
            ? `${
                modalMode === 'approve'
                  ? 'Approve'
                  : modalMode === 'reject'
                    ? 'Reject'
                    : modalMode === 'request-info'
                      ? 'Request Information —'
                      : modalMode === 'reassign'
                        ? 'Reassign Approval —'
                        : 'Review'
              } ${selected.leaveApplication.referenceNumber}`
            : 'Approval'
        }
        onClose={() => setSelected(null)}
        maxWidth="max-w-2xl"
      >
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div>
                <div className="font-semibold text-slate-900">
                  {selected.leaveApplication.employee.legalName} (
                  <span className="font-mono">{selected.leaveApplication.employee.employeeId}</span>)
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {selected.leaveApplication.leaveType.name} ·{' '}
                  <span className="font-mono">
                    {selected.leaveApplication.startDate} → {selected.leaveApplication.endDate}
                  </span>{' '}
                  · <strong>{selected.leaveApplication.deductibleUnits.toFixed(2)} day(s)</strong>
                </div>
              </div>
              <Badge tone="amber">{selected.leaveApplication.status}</Badge>
            </div>

            {modalMode === 'detail' && (
              <>
                <div className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="font-semibold text-slate-800">Employee Reason</div>
                  <p className="mt-1 text-slate-700">{selected.leaveApplication.reason}</p>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Day Breakdown ({selected.leaveApplication.calendarDays} cal /{' '}
                    {selected.leaveApplication.workingDays} working /{' '}
                    {selected.leaveApplication.sandwichDays} sandwich)
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5">Date</th>
                          <th className="px-3 py-1.5">Type</th>
                          <th className="px-3 py-1.5 text-right">Units</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {selected.leaveApplication.days.map((d) => (
                          <tr key={d.date}>
                            <td className="px-3 py-1.5 font-mono">{d.date}</td>
                            <td className="px-3 py-1.5">{d.dayType}</td>
                            <td className="px-3 py-1.5 text-right font-mono">{d.unitValue}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {selected.leaveApplication.attachments.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Attachments
                    </div>
                    <div className="space-y-1.5">
                      {selected.leaveApplication.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        >
                          <span>{att.fileName}</span>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void apiDownloadFile(
                                `/leaves/${selected.leaveApplication.id}/attachments/${att.id}/download`,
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
                  </div>
                )}

                {selected.leaveApplication.comments.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Comments & Info Requests
                    </div>
                    <div className="space-y-1.5">
                      {selected.leaveApplication.comments.map((c) => (
                        <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                          <div className="font-semibold text-slate-800">
                            {c.author.employeeProfile?.legalName ?? c.author.officialEmail} ·{' '}
                            <span className="font-normal text-slate-400">
                              {new Date(c.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-700">{c.body}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setModalMode('request-info')}
                  >
                    <MessageSquareMore className="h-4 w-4" />
                    Request Info
                  </Button>
                  {canReassign && (
                    <Button variant="outline" size="sm" onClick={() => setModalMode('reassign')}>
                      <UserCheck className="h-4 w-4" />
                      Reassign
                    </Button>
                  )}
                  <Button variant="danger" size="sm" onClick={() => setModalMode('reject')}>
                    <XCircle className="h-4 w-4" />
                    Reject
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => setModalMode('approve')}>
                    <CheckCircle2 className="h-4 w-4" />
                    Approve
                  </Button>
                </div>
              </>
            )}

            {(modalMode === 'approve' || modalMode === 'reject' || modalMode === 'request-info') && (
              <div className="space-y-3">
                <div>
                  <Label>
                    {modalMode === 'reject'
                      ? 'Rejection Reason (required)'
                      : modalMode === 'request-info'
                        ? 'Information Requested (required)'
                        : 'Approval Comment (optional)'}
                  </Label>
                  <textarea
                    rows={3}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={
                      modalMode === 'reject'
                        ? 'Provide a clear reason for rejecting this request...'
                        : modalMode === 'request-info'
                          ? 'Ask the employee for clarification or supporting details...'
                          : 'Optional note for the employee...'
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setSelected(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant={modalMode === 'reject' ? 'danger' : 'primary'}
                    disabled={
                      decisionMutation.isPending ||
                      ((modalMode === 'reject' || modalMode === 'request-info') &&
                        commentText.trim().length < 3)
                    }
                    onClick={() =>
                      decisionMutation.mutate({
                        assignmentId: selected.id,
                        mode: modalMode,
                        text: commentText,
                      })
                    }
                  >
                    {decisionMutation.isPending
                      ? 'Processing...'
                      : modalMode === 'approve'
                        ? 'Confirm Approval'
                        : modalMode === 'reject'
                          ? 'Confirm Rejection'
                          : 'Send Request'}
                  </Button>
                </div>
              </div>
            )}

            {modalMode === 'reassign' && (
              <div className="space-y-3">
                <div>
                  <Label>New Approver</Label>
                  <Select
                    value={newApproverUserId}
                    onChange={(e) => setNewApproverUserId(e.target.value)}
                  >
                    <option value="">Select active approver...</option>
                    {(approversQuery.data ?? []).map((u) => (
                      <option key={u.userId} value={u.userId}>
                        {u.legalName} ({u.employeeId ?? u.officialEmail})
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label>Reassignment Reason (required)</Label>
                  <Input
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="e.g., Approver on extended leave / offboarded"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setSelected(null)}>
                    Cancel
                  </Button>
                  <Button
                    disabled={
                      reassignMutation.isPending ||
                      !newApproverUserId ||
                      commentText.trim().length < 3
                    }
                    onClick={() =>
                      reassignMutation.mutate({
                        assignmentId: selected.id,
                        targetUserId: newApproverUserId,
                        reason: commentText.trim(),
                      })
                    }
                  >
                    {reassignMutation.isPending ? 'Reassigning...' : 'Confirm Reassignment'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
