import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power, Search, Sparkles } from 'lucide-react';
import { LEAVE_CATEGORIES, type LeaveCategory } from '@elms/shared';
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

interface LeaveTypeItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  displayColor: string;
  category: LeaveCategory;
  isPaid: boolean;
  isActive: boolean;
  allowHalfDay: boolean;
  allowHourly: boolean;
  allowNegativeBalance: boolean;
  allowBackdated: boolean;
  attachmentRequired: boolean;
  attachmentThresholdDays: number | null;
}

interface LeaveTypeFormState {
  code: string;
  name: string;
  description: string;
  displayColor: string;
  category: LeaveCategory;
  isPaid: boolean;
  allowHalfDay: boolean;
  allowHourly: boolean;
  allowNegativeBalance: boolean;
  allowBackdated: boolean;
  attachmentRequired: boolean;
  attachmentThresholdDays: string;
}

const emptyForm: LeaveTypeFormState = {
  code: '',
  name: '',
  description: '',
  displayColor: '#4f46e5',
  category: 'LEAVE',
  isPaid: true,
  allowHalfDay: true,
  allowHourly: false,
  allowNegativeBalance: false,
  allowBackdated: true,
  attachmentRequired: false,
  attachmentThresholdDays: '',
};

export function LeaveTypesPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LeaveTypeItem | null>(null);
  const [statusTarget, setStatusTarget] = useState<LeaveTypeItem | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [form, setForm] = useState<LeaveTypeFormState>(emptyForm);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['leave-types', { page, search, categoryFilter }],
    queryFn: async () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '20',
        ...(search ? { search } : {}),
        ...(categoryFilter ? { category: categoryFilter } : {}),
      });
      return apiFetch<LeaveTypeItem[]>(`/admin/leave-types?${qs.toString()}`);
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name,
        description: form.description || null,
        displayColor: form.displayColor,
        category: form.category,
        isPaid: form.isPaid,
        allowHalfDay: form.allowHalfDay,
        allowHourly: form.allowHourly,
        allowNegativeBalance: form.allowNegativeBalance,
        allowBackdated: form.allowBackdated,
        attachmentRequired: form.attachmentRequired,
        attachmentThresholdDays:
          form.attachmentRequired && form.attachmentThresholdDays
            ? Number(form.attachmentThresholdDays)
            : null,
      };
      if (editing) {
        return apiFetch(`/admin/leave-types/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/admin/leave-types', {
        method: 'POST',
        body: JSON.stringify({ code: form.code.toUpperCase(), ...payload }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leave-types'] });
      setModalOpen(false);
      setEditing(null);
      setForm(emptyForm);
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'Failed to save leave type'),
  });

  const seedMutation = useMutation({
    mutationFn: async () =>
      (await apiFetch<{ addedCount: number }>('/admin/leave-types/seed-defaults', { method: 'POST' })).data,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['leave-types'] });
      setBanner(
        data.addedCount > 0
          ? `Added ${data.addedCount} default leave type(s).`
          : 'All 17 default leave types are already configured.',
      );
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async () => {
      if (!statusTarget) return;
      return apiFetch(`/admin/leave-types/${statusTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !statusTarget.isActive, reason: statusReason || undefined }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leave-types'] });
      setStatusTarget(null);
      setStatusReason('');
    },
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setErrMsg(null);
    setModalOpen(true);
  };

  const openEdit = (item: LeaveTypeItem) => {
    setEditing(item);
    setForm({
      code: item.code,
      name: item.name,
      description: item.description ?? '',
      displayColor: item.displayColor,
      category: item.category,
      isPaid: item.isPaid,
      allowHalfDay: item.allowHalfDay,
      allowHourly: item.allowHourly,
      allowNegativeBalance: item.allowNegativeBalance,
      allowBackdated: item.allowBackdated,
      attachmentRequired: item.attachmentRequired,
      attachmentThresholdDays: item.attachmentThresholdDays ? String(item.attachmentThresholdDays) : '',
    });
    setErrMsg(null);
    setModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm text-indigo-800">
          <span>{banner}</span>
          <Button variant="ghost" size="sm" onClick={() => setBanner(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search code or name..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <Select
              className="w-40"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {LEAVE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => seedMutation.mutate()} disabled={seedMutation.isPending}>
              <Sparkles className="h-4 w-4" />
              Seed Default Types
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create Leave Type
            </Button>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {query.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : query.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load leave types" onRetry={() => void query.refetch()} />
          </div>
        ) : !query.data?.data.length ? (
          <EmptyState
            title="No leave types configured"
            description="Seed the 17 enterprise defaults or create a custom leave type."
            action={<Button onClick={() => seedMutation.mutate()}>Seed Default Types</Button>}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Leave Type</th>
                    <th className="px-4 py-3">Category / Pay</th>
                    <th className="px-4 py-3">Capabilities</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {query.data.data.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300"
                            style={{ backgroundColor: item.displayColor }}
                          />
                          <div>
                            <div className="font-medium text-slate-900">{item.name}</div>
                            <div className="font-mono text-xs text-slate-500">{item.code}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1.5">
                          <Badge tone={item.category === 'WFH' ? 'indigo' : 'slate'}>{item.category}</Badge>
                          <Badge tone={item.isPaid ? 'emerald' : 'amber'}>{item.isPaid ? 'Paid' : 'Unpaid'}</Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {[
                          item.allowHalfDay ? 'Half-day' : null,
                          item.allowHourly ? 'Hourly' : null,
                          item.allowBackdated ? 'Backdated' : null,
                          item.attachmentRequired
                            ? `Doc${item.attachmentThresholdDays ? ` (>${item.attachmentThresholdDays}d)` : ''}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Full-day only'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={item.isActive ? 'emerald' : 'slate'}>
                          {item.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(item)} title="Edit">
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setStatusTarget(item);
                              setStatusReason('');
                            }}
                            title={item.isActive ? 'Deactivate' : 'Activate'}
                          >
                            <Power className={`h-4 w-4 ${item.isActive ? 'text-amber-600' : 'text-emerald-600'}`} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {query.data.meta && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {query.data.meta.page} of {query.data.meta.totalPages} ({query.data.meta.total} types)
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= query.data.meta.totalPages}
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

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit ${editing.name}` : 'Create Leave Type'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          {errMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{errMsg}</div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Unique Code</Label>
              <Input
                value={form.code}
                disabled={Boolean(editing)}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder="VOLUNTEER"
              />
            </div>
            <div>
              <Label>Name</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <Label>Category</Label>
              <Select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as LeaveCategory })}
              >
                {LEAVE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Badge Color</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  className="h-10 w-12 cursor-pointer rounded border border-slate-300"
                  value={form.displayColor}
                  onChange={(e) => setForm({ ...form, displayColor: e.target.value })}
                />
                <Input
                  value={form.displayColor}
                  onChange={(e) => setForm({ ...form, displayColor: e.target.value })}
                />
              </div>
            </div>
          </div>

          <div>
            <Label>Description</Label>
            <Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.isPaid}
                onChange={(e) => setForm({ ...form, isPaid: e.target.checked })}
              />
              Paid Leave
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowHalfDay}
                onChange={(e) => setForm({ ...form, allowHalfDay: e.target.checked })}
              />
              Allow Half-Day
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowHourly}
                onChange={(e) => setForm({ ...form, allowHourly: e.target.checked })}
              />
              Allow Hourly Leave
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowNegativeBalance}
                onChange={(e) => setForm({ ...form, allowNegativeBalance: e.target.checked })}
              />
              Allow Negative Balance
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.allowBackdated}
                onChange={(e) => setForm({ ...form, allowBackdated: e.target.checked })}
              />
              Allow Backdated Requests
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.attachmentRequired}
                onChange={(e) => setForm({ ...form, attachmentRequired: e.target.checked })}
              />
              Attachment Required
            </label>
          </div>

          {form.attachmentRequired && (
            <div className="max-w-xs">
              <Label>Attachment Threshold (Days)</Label>
              <Input
                type="number"
                min={1}
                placeholder="e.g. 3"
                value={form.attachmentThresholdDays}
                onChange={(e) => setForm({ ...form, attachmentThresholdDays: e.target.value })}
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : 'Save Leave Type'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Activate / Deactivate Confirmation Modal */}
      <Modal
        open={Boolean(statusTarget)}
        title={statusTarget?.isActive ? 'Deactivate Leave Type' : 'Activate Leave Type'}
        onClose={() => setStatusTarget(null)}
      >
        {statusTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {statusTarget.isActive
                ? `Deactivating "${statusTarget.name}" prevents new leave applications while preserving all historical requests and balance ledger transactions.`
                : `Activate "${statusTarget.name}" so eligible employees can apply under configured policies.`}
            </p>
            <div>
              <Label>Audit Reason (Optional)</Label>
              <Input value={statusReason} onChange={(e) => setStatusReason(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStatusTarget(null)}>
                Cancel
              </Button>
              <Button
                variant={statusTarget.isActive ? 'danger' : 'primary'}
                onClick={() => toggleMutation.mutate()}
                disabled={toggleMutation.isPending}
              >
                {statusTarget.isActive ? 'Confirm Deactivate' : 'Confirm Activate'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
