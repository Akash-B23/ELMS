import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitBranch, Plus, Save, Trash2 } from 'lucide-react';
import {
  APPROVAL_MODES,
  APPROVER_TYPES,
  type ApprovalMode,
  type ApproverType,
} from '@elms/shared';
import { ApiClientError, apiFetch } from '../../lib/api-client';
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

interface WorkflowStepDto {
  stepOrder: number;
  mode: ApprovalMode;
  approverType: ApproverType;
  approverRefId?: string | null;
  slaHours?: number | null;
  escalationTargetType?: ApproverType | null;
  escalationTargetId?: string | null;
  allowAutoApproveOnTimeout: boolean;
}

interface WorkflowDto {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isDefault: boolean;
  isActive: boolean;
  routingRulesJson: {
    minDays?: number | null;
    maxDays?: number | null;
    priority?: number;
  };
  steps: WorkflowStepDto[];
}

interface ApproverUser {
  userId: string;
  legalName: string;
  employeeId: string | null;
}

interface RoleItem {
  id: string;
  name: string;
  code: string;
}

export function WorkflowsPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [minDays, setMinDays] = useState('');
  const [maxDays, setMaxDays] = useState('');
  const [priority, setPriority] = useState('10');
  const [steps, setSteps] = useState<WorkflowStepDto[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const workflowsQuery = useQuery({
    queryKey: ['admin-workflows'],
    queryFn: async () => (await apiFetch<WorkflowDto[]>('/admin/workflows')).data,
  });

  const usersQuery = useQuery({
    queryKey: ['approvals', 'approvers'],
    queryFn: async () => (await apiFetch<ApproverUser[]>('/approvals/approvers')).data,
  });

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await apiFetch<RoleItem[]>('/roles')).data,
  });

  const activeWorkflow =
    workflowsQuery.data?.find((w) => w.id === selectedId) ?? workflowsQuery.data?.[0] ?? null;

  useEffect(() => {
    if (!activeWorkflow) return;
    setName(activeWorkflow.name);
    setDescription(activeWorkflow.description ?? '');
    setIsDefault(activeWorkflow.isDefault);
    setMinDays(
      activeWorkflow.routingRulesJson?.minDays !== undefined &&
        activeWorkflow.routingRulesJson?.minDays !== null
        ? String(activeWorkflow.routingRulesJson.minDays)
        : '',
    );
    setMaxDays(
      activeWorkflow.routingRulesJson?.maxDays !== undefined &&
        activeWorkflow.routingRulesJson?.maxDays !== null
        ? String(activeWorkflow.routingRulesJson.maxDays)
        : '',
    );
    setPriority(String(activeWorkflow.routingRulesJson?.priority ?? 10));
    setSteps(
      activeWorkflow.steps.map((s) => ({
        stepOrder: s.stepOrder,
        mode: s.mode,
        approverType: s.approverType,
        approverRefId: s.approverRefId ?? null,
        slaHours: s.slaHours ?? 48,
        escalationTargetType: s.escalationTargetType ?? 'HR_ADMIN',
        escalationTargetId: s.escalationTargetId ?? null,
        allowAutoApproveOnTimeout: s.allowAutoApproveOnTimeout,
      })),
    );
  }, [activeWorkflow]);

  const createMutation = useMutation({
    mutationFn: async () =>
      apiFetch<WorkflowDto>('/admin/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          code: newCode.toUpperCase(),
          description: newDesc || null,
          isDefault: false,
          steps: [
            {
              stepOrder: 1,
              mode: 'SEQUENTIAL',
              approverType: 'REPORTING_MANAGER',
              slaHours: 48,
              escalationTargetType: 'HR_ADMIN',
              allowAutoApproveOnTimeout: false,
            },
          ],
        }),
      }),
    onSuccess: async (res) => {
      setCreateOpen(false);
      setNewName('');
      setNewCode('');
      setNewDesc('');
      setSelectedId(res.data.id);
      setFeedback({ type: 'ok', msg: `Workflow ${res.data.name} created.` });
      await queryClient.invalidateQueries({ queryKey: ['admin-workflows'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to create workflow',
      });
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!activeWorkflow) return;
      return apiFetch<WorkflowDto>(`/admin/workflows/${activeWorkflow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          description: description || null,
          isDefault,
          routingRulesJson: {
            ...(minDays !== '' ? { minDays: Number(minDays) } : { minDays: null }),
            ...(maxDays !== '' ? { maxDays: Number(maxDays) } : { maxDays: null }),
            priority: Number(priority) || 10,
          },
          steps: steps.map((s) => ({
            stepOrder: Number(s.stepOrder),
            mode: s.mode,
            approverType: s.approverType,
            approverRefId:
              s.approverType === 'SPECIFIC_USER' || s.approverType === 'ROLE'
                ? s.approverRefId || null
                : null,
            slaHours: s.slaHours ? Number(s.slaHours) : null,
            escalationTargetType: s.escalationTargetType ?? null,
            escalationTargetId: null,
            allowAutoApproveOnTimeout: s.allowAutoApproveOnTimeout,
          })),
        }),
      });
    },
    onSuccess: async () => {
      setFeedback({
        type: 'ok',
        msg: 'Workflow saved. Existing submitted leave snapshots remain unaffected.',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-workflows'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to save workflow',
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/admin/workflows/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-workflows'] });
    },
  });

  const addStep = () => {
    const nextOrder = steps.length > 0 ? Math.max(...steps.map((s) => s.stepOrder)) + 1 : 1;
    setSteps((prev) => [
      ...prev,
      {
        stepOrder: nextOrder,
        mode: 'SEQUENTIAL',
        approverType: 'HR_ADMIN',
        approverRefId: null,
        slaHours: 48,
        escalationTargetType: 'HR_ADMIN',
        allowAutoApproveOnTimeout: false,
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Approval Workflows</h2>
          <p className="text-xs text-slate-500">
            Configure single, multi-level sequential, parallel, and conditional routing with SLA escalations.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Workflow
        </Button>
      </div>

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

      {workflowsQuery.isLoading ? (
        <Card>
          <LoadingSkeleton rows={6} />
        </Card>
      ) : workflowsQuery.isError ? (
        <ErrorState
          message="Failed to load approval workflows"
          onRetry={() => void workflowsQuery.refetch()}
        />
      ) : (workflowsQuery.data?.length ?? 0) === 0 ? (
        <EmptyState
          title="No approval workflows configured"
          description="Create your first workflow to customize multi-level or parallel approvals."
          action={<Button onClick={() => setCreateOpen(true)}>Create Workflow</Button>}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4">
            {workflowsQuery.data!.map((wf) => (
              <button
                key={wf.id}
                type="button"
                onClick={() => setSelectedId(wf.id)}
                className={`w-full rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                  activeWorkflow?.id === wf.id
                    ? 'border-indigo-500 bg-indigo-50/50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-slate-900">{wf.name}</span>
                  <div className="flex gap-1">
                    {wf.isDefault && <Badge tone="indigo">Default</Badge>}
                    <Badge tone={wf.isActive ? 'emerald' : 'slate'}>
                      {wf.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                </div>
                <div className="mt-1 font-mono text-xs text-slate-500">
                  {wf.code} · {wf.steps.length} step(s)
                </div>
              </button>
            ))}
          </div>

          {activeWorkflow && (
            <Card className="p-5 space-y-5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-indigo-600" />
                  <span className="font-mono text-xs font-semibold text-slate-600">
                    {activeWorkflow.code}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      toggleStatusMutation.mutate({
                        id: activeWorkflow.id,
                        isActive: !activeWorkflow.isActive,
                      })
                    }
                  >
                    {activeWorkflow.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button
                    size="sm"
                    disabled={saveMutation.isPending || steps.length === 0}
                    onClick={() => saveMutation.mutate()}
                  >
                    <Save className="h-4 w-4" />
                    {saveMutation.isPending ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Workflow Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div>
                  <Label>Description</Label>
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-4 items-end">
                <div>
                  <Label>Min Days Rule</Label>
                  <Input
                    type="number"
                    step="0.5"
                    placeholder="Any"
                    value={minDays}
                    onChange={(e) => setMinDays(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Max Days Rule</Label>
                  <Input
                    type="number"
                    step="0.5"
                    placeholder="Any"
                    value={maxDays}
                    onChange={(e) => setMaxDays(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Priority</Label>
                  <Input
                    type="number"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 h-10">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                  />
                  Organization Default
                </label>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Approval Steps (Use same Step Order for Parallel Approvers)
                  </h3>
                  <Button size="sm" variant="outline" onClick={addStep}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Step
                  </Button>
                </div>

                {steps.map((step, idx) => (
                  <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="grid gap-3 sm:grid-cols-4">
                      <div>
                        <Label>Step Order</Label>
                        <Input
                          type="number"
                          min={1}
                          value={step.stepOrder}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1;
                            setSteps((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, stepOrder: val } : s)),
                            );
                          }}
                        />
                      </div>
                      <div>
                        <Label>Mode</Label>
                        <Select
                          value={step.mode}
                          onChange={(e) => {
                            const val = e.target.value as ApprovalMode;
                            setSteps((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, mode: val } : s)),
                            );
                          }}
                        >
                          {APPROVAL_MODES.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <Label>Approver Type</Label>
                        <Select
                          value={step.approverType}
                          onChange={(e) => {
                            const val = e.target.value as ApproverType;
                            setSteps((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, approverType: val, approverRefId: null } : s,
                              ),
                            );
                          }}
                        >
                          {APPROVER_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <Label>SLA Hours</Label>
                        <Input
                          type="number"
                          min={1}
                          value={step.slaHours ?? ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            setSteps((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, slaHours: val } : s)),
                            );
                          }}
                        />
                      </div>
                    </div>

                    {(step.approverType === 'SPECIFIC_USER' || step.approverType === 'ROLE') && (
                      <div>
                        <Label>
                          {step.approverType === 'SPECIFIC_USER' ? 'Specific Approver' : 'Target Role'}
                        </Label>
                        <Select
                          value={step.approverRefId ?? ''}
                          onChange={(e) => {
                            const val = e.target.value || null;
                            setSteps((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, approverRefId: val } : s)),
                            );
                          }}
                        >
                          <option value="">Select...</option>
                          {step.approverType === 'SPECIFIC_USER'
                            ? (usersQuery.data ?? []).map((u) => (
                                <option key={u.userId} value={u.userId}>
                                  {u.legalName} ({u.employeeId ?? u.userId.slice(0, 6)})
                                </option>
                              ))
                            : (rolesQuery.data ?? []).map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name} ({r.code})
                                </option>
                              ))}
                        </Select>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="w-48">
                          <Label>Escalation Target</Label>
                          <Select
                            value={step.escalationTargetType ?? 'HR_ADMIN'}
                            onChange={(e) => {
                              const val = e.target.value as ApproverType;
                              setSteps((prev) =>
                                prev.map((s, i) =>
                                  i === idx ? { ...s, escalationTargetType: val } : s,
                                ),
                              );
                            }}
                          >
                            {APPROVER_TYPES.filter(
                              (t) => t !== 'SPECIFIC_USER' && t !== 'ROLE',
                            ).map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-700 mt-5">
                          <input
                            type="checkbox"
                            checked={step.allowAutoApproveOnTimeout}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSteps((prev) =>
                                prev.map((s, i) =>
                                  i === idx ? { ...s, allowAutoApproveOnTimeout: checked } : s,
                                ),
                              );
                            }}
                          />
                          Auto-approve on SLA timeout (disabled by default)
                        </label>
                      </div>

                      {steps.length > 1 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      <Modal open={createOpen} title="Create Approval Workflow" onClose={() => setCreateOpen(false)}>
        <div className="space-y-4">
          <div>
            <Label>Workflow Name</Label>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Executive Multi-Step Approval"
            />
          </div>
          <div>
            <Label>Workflow Code</Label>
            <Input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="e.g., EXEC-2LVL"
            />
          </div>
          <div>
            <Label>Description</Label>
            <Input
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Optional description"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={createMutation.isPending || newName.trim().length < 2 || newCode.trim().length < 2}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Creating...' : 'Create Workflow'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
