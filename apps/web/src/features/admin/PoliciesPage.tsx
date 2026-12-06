import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CopyPlus, Plus, Save, UserCheck } from 'lucide-react';
import {
  ACCRUAL_FREQUENCIES,
  CONSUMPTION_PRIORITIES,
  PRORATION_METHODS,
  ROUNDING_MODES,
  SANDWICH_MODES,
  type AccrualFrequency,
  type ConsumptionPriority,
  type PolicyVersionStatus,
  type ProrationMethod,
  type RoundingMode,
  type SandwichMode,
} from '@elms/shared';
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

interface PolicySummary {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  _count: { employees: number };
  versions: Array<{ id: string; versionNumber: number; status: PolicyVersionStatus; effectiveFrom: string }>;
}

interface PolicyLeaveTypeDraft {
  leaveTypeId: string;
  leaveTypeName: string;
  leaveTypeCode: string;
  annualEntitlement: number;
  minDuration: number;
  advanceNoticeDays: number;
  probationEligible: boolean;
  maxNegativeBalance: number;
  sandwichMode: SandwichMode;
  frequency: AccrualFrequency;
  prorationMethod: ProrationMethod;
  roundingMode: RoundingMode;
  cfEnabled: boolean;
  maxCarryForwardDays: number;
  consumptionPriority: ConsumptionPriority;
  encEnabled: boolean;
  maxEncashmentDays: number;
  approvalWorkflowId: string | null;
}

interface PolicyVersionDetail {
  id: string;
  versionNumber: number;
  status: PolicyVersionStatus;
  effectiveFrom: string;
  effectiveTo: string | null;
  leaveYearType: 'CALENDAR' | 'FINANCIAL';
  leaveYearStartMonth: number;
  pendingStrategy: 'RESERVE_ON_SUBMIT' | 'DEDUCT_ON_APPROVAL';
  leaveTypes: Array<{
    leaveTypeId: string;
    annualEntitlement: string;
    minDuration: string;
    advanceNoticeDays: number;
    probationEligible: boolean;
    maxNegativeBalance: string;
    approvalWorkflowId: string | null;
    sandwichRuleJson: { mode?: SandwichMode };
    leaveType: { id: string; name: string; code: string };
    accrualRule: { frequency: AccrualFrequency; prorationMethod: ProrationMethod; roundingMode: RoundingMode } | null;
    carryForwardRule: {
      enabled: boolean;
      maxCarryForwardDays: string;
      consumptionPriority: ConsumptionPriority;
    } | null;
    encashmentRule: { enabled: boolean; maxEncashmentDays: string } | null;
  }>;
}

interface PolicyDetail extends PolicySummary {
  description: string | null;
  versions: PolicyVersionDetail[];
}

interface RefItem {
  id: string;
  name: string;
  code: string;
}

export function PoliciesPage() {
  const queryClient = useQueryClient();
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [draftItems, setDraftItems] = useState<PolicyLeaveTypeDraft[]>([]);
  const [draftEffectiveFrom, setDraftEffectiveFrom] = useState('');
  const [draftPendingStrategy, setDraftPendingStrategy] = useState<'RESERVE_ON_SUBMIT' | 'DEDUCT_ON_APPROVAL'>(
    'RESERVE_ON_SUBMIT',
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignDeptId, setAssignDeptId] = useState('');
  const [assignLocId, setAssignLocId] = useState('');
  const [assignEmpTypeId, setAssignEmpTypeId] = useState('');
  const [assignDate, setAssignDate] = useState(new Date().toISOString().slice(0, 10));
  const [addLtId, setAddLtId] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const listQuery = useQuery({
    queryKey: ['leave-policies'],
    queryFn: async () => (await apiFetch<PolicySummary[]>('/admin/leave-policies')).data,
  });

  const activePolicyId = selectedPolicyId ?? listQuery.data?.[0]?.id ?? null;

  const detailQuery = useQuery({
    queryKey: ['leave-policies', activePolicyId],
    enabled: Boolean(activePolicyId),
    queryFn: async () => (await apiFetch<PolicyDetail>(`/admin/leave-policies/${activePolicyId}`)).data,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['leave-types', 'all'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/leave-types?limit=100')).data,
  });
  const departmentsQuery = useQuery({
    queryKey: ['structure', 'departments'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/departments')).data,
  });
  const locationsQuery = useQuery({
    queryKey: ['structure', 'locations'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/locations')).data,
  });
  const empTypesQuery = useQuery({
    queryKey: ['structure', 'employment-types'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/employment-types')).data,
  });
  const workflowsQuery = useQuery({
    queryKey: ['admin-workflows'],
    queryFn: async () => (await apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/workflows')).data,
  });

  const activeVersion =
    detailQuery.data?.versions.find((v) => v.id === selectedVersionId) ?? detailQuery.data?.versions[0] ?? null;

  useEffect(() => {
    if (!activeVersion) return;
    setDraftEffectiveFrom(activeVersion.effectiveFrom.slice(0, 10));
    setDraftPendingStrategy(activeVersion.pendingStrategy);
    setDraftItems(
      activeVersion.leaveTypes.map((lt) => ({
        leaveTypeId: lt.leaveTypeId,
        leaveTypeName: lt.leaveType.name,
        leaveTypeCode: lt.leaveType.code,
        annualEntitlement: Number(lt.annualEntitlement),
        minDuration: Number(lt.minDuration),
        advanceNoticeDays: lt.advanceNoticeDays,
        probationEligible: lt.probationEligible,
        maxNegativeBalance: Number(lt.maxNegativeBalance),
        sandwichMode: lt.sandwichRuleJson?.mode ?? 'DISABLED',
        frequency: lt.accrualRule?.frequency ?? 'MONTHLY',
        prorationMethod: lt.accrualRule?.prorationMethod ?? 'DAILY_PRO_RATA',
        roundingMode: lt.accrualRule?.roundingMode ?? 'NEAREST_HALF',
        cfEnabled: lt.carryForwardRule?.enabled ?? false,
        maxCarryForwardDays: Number(lt.carryForwardRule?.maxCarryForwardDays ?? 0),
        consumptionPriority: lt.carryForwardRule?.consumptionPriority ?? 'CARRY_FORWARD_FIRST',
        encEnabled: lt.encashmentRule?.enabled ?? false,
        maxEncashmentDays: Number(lt.encashmentRule?.maxEncashmentDays ?? 0),
        approvalWorkflowId: lt.approvalWorkflowId ?? null,
      })),
    );
  }, [activeVersion]);

  const createPolicyMutation = useMutation({
    mutationFn: async () =>
      (
        await apiFetch<PolicyDetail>('/admin/leave-policies', {
          method: 'POST',
          body: JSON.stringify({
            name: newName,
            code: newCode,
            description: newDesc || null,
            initialVersion: {
              effectiveFrom: new Date().toISOString().slice(0, 10),
              leaveTypes: [],
            },
          }),
        })
      ).data,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['leave-policies'] });
      setSelectedPolicyId(created.id);
      setCreateOpen(false);
      setNewName('');
      setNewCode('');
      setNewDesc('');
    },
    onError: (err) => setFeedback({ type: 'err', msg: err instanceof ApiClientError ? err.message : 'Create failed' }),
  });

  const cloneVersionMutation = useMutation({
    mutationFn: async () => {
      if (!activePolicyId || !activeVersion) return;
      return (
        await apiFetch<PolicyVersionDetail>(`/admin/leave-policies/${activePolicyId}/versions`, {
          method: 'POST',
          body: JSON.stringify({
            effectiveFrom: new Date().toISOString().slice(0, 10),
            leaveYearType: activeVersion.leaveYearType,
            leaveYearStartMonth: activeVersion.leaveYearStartMonth,
            pendingStrategy: activeVersion.pendingStrategy,
            cloneFromVersionId: activeVersion.id,
          }),
        })
      ).data;
    },
    onSuccess: (ver) => {
      queryClient.invalidateQueries({ queryKey: ['leave-policies', activePolicyId] });
      if (ver) setSelectedVersionId(ver.id);
      setFeedback({ type: 'ok', msg: 'New draft version created from snapshot.' });
    },
  });

  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      if (!activePolicyId || !activeVersion) return;
      return apiFetch(`/admin/leave-policies/${activePolicyId}/versions/${activeVersion.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          effectiveFrom: draftEffectiveFrom,
          leaveYearType: activeVersion.leaveYearType,
          leaveYearStartMonth: activeVersion.leaveYearStartMonth,
          pendingStrategy: draftPendingStrategy,
          leaveTypes: draftItems.map((i) => ({
            leaveTypeId: i.leaveTypeId,
            annualEntitlement: i.annualEntitlement,
            minDuration: i.minDuration,
            advanceNoticeDays: i.advanceNoticeDays,
            probationEligible: i.probationEligible,
            maxNegativeBalance: i.maxNegativeBalance,
            sandwichRule: { mode: i.sandwichMode },
            approvalWorkflowId: i.approvalWorkflowId ?? null,
            accrualRule: {
              frequency: i.frequency,
              prorationMethod: i.prorationMethod,
              roundingMode: i.roundingMode,
            },
            carryForwardRule: {
              enabled: i.cfEnabled,
              maxCarryForwardDays: i.maxCarryForwardDays,
              consumptionPriority: i.consumptionPriority,
            },
            encashmentRule: {
              enabled: i.encEnabled,
              minBalanceToRetain: 0,
              maxEncashmentDays: i.maxEncashmentDays,
              requiresHrApproval: true,
            },
          })),
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leave-policies', activePolicyId] });
      setFeedback({ type: 'ok', msg: 'Draft policy version saved.' });
    },
    onError: (err) => setFeedback({ type: 'err', msg: err instanceof ApiClientError ? err.message : 'Save failed' }),
  });

  const activateVersionMutation = useMutation({
    mutationFn: async () => {
      if (!activePolicyId || !activeVersion) return;
      return apiFetch(`/admin/leave-policies/${activePolicyId}/versions/${activeVersion.id}/activate`, {
        method: 'POST',
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['leave-policies'] });
      setFeedback({ type: 'ok', msg: 'Policy version activated!' });
    },
  });

  const assignMutation = useMutation({
    mutationFn: async () => {
      if (!activePolicyId) return;
      return (
        await apiFetch<{ assignedCount: number }>(`/admin/leave-policies/${activePolicyId}/assign`, {
          method: 'POST',
          body: JSON.stringify({
            effectiveFrom: assignDate,
            departmentId: assignDeptId || undefined,
            locationId: assignLocId || undefined,
            employmentTypeId: assignEmpTypeId || undefined,
          }),
        })
      ).data;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['leave-policies'] });
      setAssignOpen(false);
      if (res) setFeedback({ type: 'ok', msg: `Assigned policy to ${res.assignedCount} employee(s).` });
    },
    onError: (err) => setFeedback({ type: 'err', msg: err instanceof ApiClientError ? err.message : 'Assign failed' }),
  });

  const isDraft = activeVersion?.status === 'DRAFT';

  const addLeaveTypeToDraft = () => {
    const found = leaveTypesQuery.data?.find((l) => l.id === addLtId);
    if (!found || draftItems.some((d) => d.leaveTypeId === found.id)) return;
    setDraftItems([
      ...draftItems,
      {
        leaveTypeId: found.id,
        leaveTypeName: found.name,
        leaveTypeCode: found.code,
        annualEntitlement: 12,
        minDuration: 0.5,
        advanceNoticeDays: 0,
        probationEligible: true,
        maxNegativeBalance: 0,
        sandwichMode: 'DISABLED',
        frequency: 'MONTHLY',
        prorationMethod: 'DAILY_PRO_RATA',
        roundingMode: 'NEAREST_HALF',
        cfEnabled: false,
        maxCarryForwardDays: 0,
        consumptionPriority: 'CARRY_FORWARD_FIRST',
        encEnabled: false,
        maxEncashmentDays: 0,
        approvalWorkflowId: null,
      },
    ]);
    setAddLtId('');
  };

  if (listQuery.isLoading) return <LoadingSkeleton rows={6} />;
  if (listQuery.isError) return <ErrorState message="Failed to load leave policies" />;

  return (
    <div className="grid gap-6 lg:grid-cols-4">
      <Card className="p-4 lg:col-span-1 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h2 className="text-sm font-semibold text-slate-900">Leave Policies</h2>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            New
          </Button>
        </div>
        {!listQuery.data?.length ? (
          <EmptyState title="No policies" description="Create your first leave policy." />
        ) : (
          <div className="space-y-2">
            {listQuery.data.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPolicyId(p.id);
                  setSelectedVersionId(null);
                  setFeedback(null);
                }}
                className={`w-full rounded-lg border px-3 py-2.5 text-left text-sm cursor-pointer ${
                  activePolicyId === p.id
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-950'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="font-medium">{p.name}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  <span className="font-mono">{p.code}</span> · {p._count.employees} employees
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-5 lg:col-span-3 space-y-5">
        {detailQuery.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : detailQuery.data ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{detailQuery.data.name}</h2>
                <p className="text-xs text-slate-500">{detailQuery.data.description || detailQuery.data.code}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setAssignOpen(true)}>
                  <UserCheck className="h-3.5 w-3.5" />
                  Assign Policy
                </Button>
                {activeVersion && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => cloneVersionMutation.mutate()}
                    disabled={cloneVersionMutation.isPending}
                  >
                    <CopyPlus className="h-3.5 w-3.5" />
                    Clone New Draft
                  </Button>
                )}
              </div>
            </div>

            {feedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs ${
                  feedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {feedback.msg}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {detailQuery.data.versions.map((v) => (
                <Button
                  key={v.id}
                  size="sm"
                  variant={activeVersion?.id === v.id ? 'primary' : 'outline'}
                  onClick={() => setSelectedVersionId(v.id)}
                >
                  v{v.versionNumber} ({v.status})
                </Button>
              ))}
            </div>

            {activeVersion && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <Label>Effective From</Label>
                    <Input
                      type="date"
                      disabled={!isDraft}
                      value={draftEffectiveFrom}
                      onChange={(e) => setDraftEffectiveFrom(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>Pending Strategy</Label>
                    <Select
                      disabled={!isDraft}
                      value={draftPendingStrategy}
                      onChange={(e) =>
                        setDraftPendingStrategy(e.target.value as 'RESERVE_ON_SUBMIT' | 'DEDUCT_ON_APPROVAL')
                      }
                    >
                      <option value="RESERVE_ON_SUBMIT">Reserve on Submission</option>
                      <option value="DEDUCT_ON_APPROVAL">Deduct on Approval</option>
                    </Select>
                  </div>
                  <div className="flex items-end justify-end gap-2">
                    {isDraft ? (
                      <>
                        <Button size="sm" variant="outline" onClick={() => saveDraftMutation.mutate()}>
                          <Save className="h-3.5 w-3.5" />
                          Save Draft
                        </Button>
                        <Button size="sm" onClick={() => activateVersionMutation.mutate()}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Activate
                        </Button>
                      </>
                    ) : (
                      <Badge tone={activeVersion.status === 'ACTIVE' ? 'emerald' : 'slate'}>
                        Immutable ({activeVersion.status})
                      </Badge>
                    )}
                  </div>
                </div>

                {isDraft && (
                  <div className="flex items-center gap-2">
                    <Select className="max-w-xs" value={addLtId} onChange={(e) => setAddLtId(e.target.value)}>
                      <option value="">Add leave type to version...</option>
                      {leaveTypesQuery.data?.map((lt) => (
                        <option key={lt.id} value={lt.id}>
                          {lt.name} ({lt.code})
                        </option>
                      ))}
                    </Select>
                    <Button variant="outline" size="sm" onClick={addLeaveTypeToDraft} disabled={!addLtId}>
                      Add
                    </Button>
                  </div>
                )}

                <div className="space-y-3">
                  {draftItems.map((item, idx) => (
                    <div key={item.leaveTypeId} className="rounded-xl border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-slate-900">{item.leaveTypeName}</span>{' '}
                          <span className="font-mono text-xs text-slate-500">({item.leaveTypeCode})</span>
                        </div>
                        {isDraft && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDraftItems(draftItems.filter((_, i) => i !== idx))}
                          >
                            Remove
                          </Button>
                        )}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-4 text-xs">
                        <div>
                          <Label>Annual Days</Label>
                          <Input
                            type="number"
                            disabled={!isDraft}
                            value={item.annualEntitlement}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, annualEntitlement: Number(e.target.value) };
                              setDraftItems(next);
                            }}
                          />
                        </div>
                        <div>
                          <Label>Accrual Frequency</Label>
                          <Select
                            disabled={!isDraft}
                            value={item.frequency}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, frequency: e.target.value as AccrualFrequency };
                              setDraftItems(next);
                            }}
                          >
                            {ACCRUAL_FREQUENCIES.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Proration</Label>
                          <Select
                            disabled={!isDraft}
                            value={item.prorationMethod}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, prorationMethod: e.target.value as ProrationMethod };
                              setDraftItems(next);
                            }}
                          >
                            {PRORATION_METHODS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Sandwich Rule</Label>
                          <Select
                            disabled={!isDraft}
                            value={item.sandwichMode}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, sandwichMode: e.target.value as SandwichMode };
                              setDraftItems(next);
                            }}
                          >
                            {SANDWICH_MODES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Rounding</Label>
                          <Select
                            disabled={!isDraft}
                            value={item.roundingMode}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, roundingMode: e.target.value as RoundingMode };
                              setDraftItems(next);
                            }}
                          >
                            {ROUNDING_MODES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Carry-Forward Max</Label>
                          <Input
                            type="number"
                            disabled={!isDraft}
                            value={item.maxCarryForwardDays}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              const next = [...draftItems];
                              next[idx] = { ...item, cfEnabled: val > 0, maxCarryForwardDays: val };
                              setDraftItems(next);
                            }}
                          />
                        </div>
                        <div>
                          <Label>CF Priority</Label>
                          <Select
                            disabled={!isDraft}
                            value={item.consumptionPriority}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, consumptionPriority: e.target.value as ConsumptionPriority };
                              setDraftItems(next);
                            }}
                          >
                            {CONSUMPTION_PRIORITIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Encashment Max</Label>
                          <Input
                            type="number"
                            disabled={!isDraft}
                            value={item.maxEncashmentDays}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              const next = [...draftItems];
                              next[idx] = { ...item, encEnabled: val > 0, maxEncashmentDays: val };
                              setDraftItems(next);
                            }}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Label>Approval Workflow Override</Label>
                          <Select
                            disabled={!isDraft}
                            value={item.approvalWorkflowId ?? ''}
                            onChange={(e) => {
                              const next = [...draftItems];
                              next[idx] = { ...item, approvalWorkflowId: e.target.value || null };
                              setDraftItems(next);
                            }}
                          >
                            <option value="">Organization Routing Rules / Default</option>
                            {(workflowsQuery.data ?? []).map((wf) => (
                              <option key={wf.id} value={wf.id}>
                                {wf.name} ({wf.code})
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <EmptyState title="Select a policy" description="Choose or create a leave policy to configure versions." />
        )}
      </Card>

      <Modal open={createOpen} title="Create Leave Policy" onClose={() => setCreateOpen(false)}>
        <div className="space-y-4">
          <div>
            <Label>Policy Code</Label>
            <Input value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} placeholder="EXEC-2026" />
          </div>
          <div>
            <Label>Policy Name</Label>
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Senior Management Policy" />
          </div>
          <div>
            <Label>Description</Label>
            <Input value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createPolicyMutation.mutate()} disabled={createPolicyMutation.isPending}>
              Create Policy
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={assignOpen} title="Assign Policy to Employees" onClose={() => setAssignOpen(false)}>
        <div className="space-y-4">
          <div>
            <Label>Effective From</Label>
            <Input type="date" value={assignDate} onChange={(e) => setAssignDate(e.target.value)} />
          </div>
          <div>
            <Label>Department (Optional)</Label>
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
            <Label>Location (Optional)</Label>
            <Select value={assignLocId} onChange={(e) => setAssignLocId(e.target.value)}>
              <option value="">—</option>
              {locationsQuery.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Employment Type (Optional)</Label>
            <Select value={assignEmpTypeId} onChange={(e) => setAssignEmpTypeId(e.target.value)}>
              <option value="">—</option>
              {empTypesQuery.data?.map((et) => (
                <option key={et.id} value={et.id}>
                  {et.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => assignMutation.mutate()} disabled={assignMutation.isPending}>
              Assign Policy
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
