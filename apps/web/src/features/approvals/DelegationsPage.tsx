import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Plus } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../lib/api-client';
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

interface DelegationRow {
  id: string;
  delegatorId: string;
  delegateId: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  isActive: boolean;
  scopeJson: { leaveTypeIds?: string[] } | null;
  delegator: { id: string; officialEmail: string; employeeProfile?: { legalName: string; employeeId: string } | null };
  delegate: { id: string; officialEmail: string; employeeProfile?: { legalName: string; employeeId: string } | null };
}

interface ApproverUser {
  userId: string;
  officialEmail: string;
  legalName: string;
  employeeId: string | null;
}

export function DelegationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [delegateId, setDelegateId] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  );
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const listQuery = useQuery({
    queryKey: ['delegations'],
    queryFn: async () => (await apiFetch<DelegationRow[]>('/approvals/delegations')).data,
  });

  const approversQuery = useQuery({
    queryKey: ['approvals', 'approvers'],
    queryFn: async () => (await apiFetch<ApproverUser[]>('/approvals/approvers')).data,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/approvals/delegations', {
        method: 'POST',
        body: JSON.stringify({
          delegateId,
          startDate,
          endDate,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        }),
      }),
    onSuccess: async () => {
      setOpen(false);
      setDelegateId('');
      setReason('');
      setFeedback({ type: 'ok', msg: 'Approval delegation created.' });
      await queryClient.invalidateQueries({ queryKey: ['delegations'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to create delegation',
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (id: string) =>
      apiFetch(`/approvals/delegations/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setFeedback({ type: 'ok', msg: 'Delegation revoked.' });
      await queryClient.invalidateQueries({ queryKey: ['delegations'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to revoke delegation',
      });
    },
  });

  const items = listQuery.data ?? [];
  const candidateDelegates = (approversQuery.data ?? []).filter((u) => u.userId !== user?.id);

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Approval Delegations</h2>
          <p className="text-xs text-slate-500">
            Temporarily route your pending approval authority to a peer or backup manager.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" />
          New Delegation
        </Button>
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

      <Card className="overflow-hidden">
        {listQuery.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : listQuery.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load delegations" onRetry={() => void listQuery.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No delegations configured"
            description="Create a time-bounded delegation before going on leave or travel."
            action={<Button onClick={() => setOpen(true)}>Create Delegation</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Delegator</th>
                  <th className="px-4 py-3 font-medium">Delegate</th>
                  <th className="px-4 py-3 font-medium">Window</th>
                  <th className="px-4 py-3 font-medium">Reason</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-xs font-medium text-slate-900">
                      {d.delegator.employeeProfile?.legalName ?? d.delegator.officialEmail}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-900">
                      {d.delegate.employeeProfile?.legalName ?? d.delegate.officialEmail}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {d.startDate} → {d.endDate}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{d.reason || '—'}</td>
                    <td className="px-4 py-3">
                      <Badge tone={d.isActive ? 'emerald' : 'slate'}>
                        {d.isActive ? 'ACTIVE' : 'REVOKED'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {d.isActive && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={revokeMutation.isPending}
                          onClick={() => revokeMutation.mutate(d.id)}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={open} title="Create Approval Delegation" onClose={() => setOpen(false)}>
        <div className="space-y-4">
          <div>
            <Label>Delegate Approver</Label>
            <Select value={delegateId} onChange={(e) => setDelegateId(e.target.value)}>
              <option value="">Select active colleague...</option>
              {candidateDelegates.map((u) => (
                <option key={u.userId} value={u.userId}>
                  {u.legalName} ({u.employeeId ?? u.officialEmail})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Start Date</Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div>
              <Label>End Date</Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Reason (optional)</Label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Out of office on annual leave"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={createMutation.isPending || !delegateId || !startDate || !endDate}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Saving...' : 'Create Delegation'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
