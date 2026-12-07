import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowRightLeft,
  Clock,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  UserMinus,
} from 'lucide-react';
import { EMPLOYMENT_STATUSES, PERMISSIONS } from '@elms/shared';
import { apiFetch, ApiClientError } from '../../lib/api-client';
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
  Textarea,
} from '../../components/ui/primitives';

interface RefItem {
  id: string;
  name: string;
  code: string;
}

interface EmployeeRecord {
  id: string;
  employeeId: string;
  legalName: string;
  preferredName: string | null;
  officialEmail: string;
  phone: string | null;
  joiningDate: string;
  lastWorkingDate?: string | null;
  employmentEpisode?: number;
  employmentStatus: string;
  country: string;
  timezone: string;
  department: RefItem;
  designation: RefItem;
  location: RefItem;
  employmentType: RefItem;
  workingCalendar: RefItem | null;
  holidayCalendar: RefItem | null;
  leavePolicy: RefItem | null;
  user: { id: string; status: string };
  managers: Array<{ relationshipType: string; manager: { id: string; employeeId: string; legalName: string } }>;
}

interface OffboardPreview {
  lastWorkingDate: string;
  futureLeaves: Array<{
    id: string;
    referenceNumber: string;
    leaveType: { name: string; code: string };
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
  }>;
  pendingApprovals: Array<{
    assignmentId: string;
    referenceNumber: string;
    applicant: { legalName: string; employeeId: string };
    startDate: string;
    endDate: string;
  }>;
  directReports: Array<{
    relationshipId: string;
    employee: { id: string; legalName: string; employeeId: string };
  }>;
  settlementPreview: {
    leaveYear: number;
    totalAvailableDays: number;
    totalEncashableDays: number;
    totalNegativeRecoveryDays: number;
    items: Array<{
      leaveTypeId: string;
      leaveTypeCode: string;
      leaveTypeName: string;
      availableBalance: number;
      encashableDays: number;
      negativeRecoveryDays: number;
    }>;
  };
}

const createEmpSchema = z.object({
  employeeId: z.string().trim().min(2),
  legalName: z.string().trim().min(2),
  officialEmail: z.string().trim().email(),
  phone: z.string().trim().optional(),
  joiningDate: z.string().min(1),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES),
  employmentTypeId: z.string().uuid(),
  departmentId: z.string().uuid(),
  designationId: z.string().uuid(),
  locationId: z.string().uuid(),
  country: z.string().trim().min(2),
  timezone: z.string().trim().min(2),
  reportingManagerId: z.string().optional(),
  leavePolicyId: z.string().optional(),
  workScheduleId: z.string().optional(),
  holidayCalendarId: z.string().optional(),
  initializeBalances: z.boolean().default(true),
});

export function EmployeesPage() {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission(PERMISSIONS.EMPLOYEE_WRITE);
  const canLifecycle = hasPermission(PERMISSIONS.EMPLOYEE_LIFECYCLE);
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeRecord | null>(null);
  const [historyTarget, setHistoryTarget] = useState<EmployeeRecord | null>(null);
  const [historyTab, setHistoryTab] = useState<'timeline' | 'balances'>('timeline');
  const [transferTarget, setTransferTarget] = useState<EmployeeRecord | null>(null);
  const [offboardTarget, setOffboardTarget] = useState<EmployeeRecord | null>(null);
  const [rehireTarget, setRehireTarget] = useState<EmployeeRecord | null>(null);
  const [inviteInfo, setInviteInfo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const employeesQuery = useQuery({
    queryKey: ['employees', { page, search, departmentId, statusFilter }],
    queryFn: async () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '15',
        ...(search ? { search } : {}),
        ...(departmentId ? { departmentId } : {}),
        ...(statusFilter ? { employmentStatus: statusFilter } : {}),
      });
      return apiFetch<EmployeeRecord[]>(`/employees?${qs.toString()}`);
    },
  });

  const allEmployeesQuery = useQuery({
    queryKey: ['employees', 'all-for-select'],
    enabled: canWrite || canLifecycle,
    queryFn: async () => (await apiFetch<EmployeeRecord[]>('/employees?limit=100')).data,
  });

  const approversQuery = useQuery({
    queryKey: ['approvals', 'approvers-directory'],
    enabled: Boolean(offboardTarget),
    queryFn: async () =>
      (
        await apiFetch<
          Array<{ userId: string; legalName: string; officialEmail: string; employeeId: string | null }>
        >('/approvals/approvers')
      ).data,
  });

  const departmentsQuery = useQuery({
    queryKey: ['structure', 'departments'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/departments')).data,
  });
  const designationsQuery = useQuery({
    queryKey: ['structure', 'designations'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/designations')).data,
  });
  const locationsQuery = useQuery({
    queryKey: ['structure', 'locations'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/locations')).data,
  });
  const empTypesQuery = useQuery({
    queryKey: ['structure', 'employment-types'],
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/structure/employment-types')).data,
  });
  const policiesQuery = useQuery({
    queryKey: ['leave-policies', 'selector'],
    enabled: hasPermission(PERMISSIONS.POLICY_MANAGE),
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/leave-policies')).data,
  });
  const workingCalsQuery = useQuery({
    queryKey: ['working-calendars'],
    enabled: hasPermission(PERMISSIONS.CALENDAR_MANAGE),
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/working-calendars')).data,
  });
  const holidayCalsQuery = useQuery({
    queryKey: ['holiday-calendars'],
    enabled: hasPermission(PERMISSIONS.CALENDAR_MANAGE),
    queryFn: async () => (await apiFetch<RefItem[]>('/admin/holiday-calendars')).data,
  });

  const historyQuery = useQuery({
    queryKey: ['employees', historyTarget?.id, 'history'],
    enabled: Boolean(historyTarget),
    queryFn: async () =>
      (
        await apiFetch<
          Array<{ id: string; changeType: string; effectiveDate: string; reason: string | null; createdAt: string }>
        >(`/employees/${historyTarget!.id}/history`)
      ).data,
  });

  const empBalancesQuery = useQuery({
    queryKey: ['employees', historyTarget?.id, 'balances'],
    enabled: Boolean(historyTarget) && historyTab === 'balances',
    queryFn: async () =>
      (
        await apiFetch<{
          leaveYear: number;
          balances: Array<{
            leaveTypeId: string;
            availableBalance: number;
            consumed: number;
            pendingReserved: number;
            leaveType: { code: string; name: string };
          }>;
        }>(`/employees/${historyTarget!.id}/balances`)
      ).data,
  });

  const createForm = useForm<z.infer<typeof createEmpSchema>>({
    resolver: zodResolver(createEmpSchema),
    defaultValues: {
      employmentStatus: 'ACTIVE',
      country: 'United States',
      timezone: 'America/New_York',
      joiningDate: new Date().toISOString().slice(0, 10),
      initializeBalances: true,
    },
  });

  const createMutation = useMutation({
    mutationFn: async (values: z.infer<typeof createEmpSchema>) =>
      (
        await apiFetch<{
          employee: EmployeeRecord;
          devActivationToken?: string;
          initializedBalances?: { initialized: Array<{ leaveTypeCode: string; amount: number }> } | null;
        }>('/employees', {
          method: 'POST',
          body: JSON.stringify({
            ...values,
            reportingManagerId: values.reportingManagerId || null,
            leavePolicyId: values.leavePolicyId || null,
            workScheduleId: values.workScheduleId || null,
            holidayCalendarId: values.holidayCalendarId || null,
          }),
        })
      ).data,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setCreateOpen(false);
      createForm.reset();
      setFormError(null);
      const balCount = data.initializedBalances?.initialized.length ?? 0;
      setInviteInfo(
        data.devActivationToken
          ? `Employee onboarded (${balCount} balance accounts initialized). Dev activation token: ${data.devActivationToken}`
          : `Employee onboarded (${balCount} balance accounts initialized) and invitation issued.`,
      );
    },
    onError: (err) => setFormError(err instanceof ApiClientError ? err.message : 'Failed to create employee'),
  });

  const updateMutation = useMutation({
    mutationFn: async (payload: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/employees/${payload.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload.body),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setEditing(null);
      setFormError(null);
    },
    onError: (err) => setFormError(err instanceof ApiClientError ? err.message : 'Failed to update employee'),
  });

  // Edit state
  const [editLegalName, setEditLegalName] = useState('');
  const [editStatus, setEditStatus] = useState('ACTIVE');
  const [editDeptId, setEditDeptId] = useState('');
  const [editWorkCalId, setEditWorkCalId] = useState('');
  const [editHolCalId, setEditHolCalId] = useState('');
  const [editReason, setEditReason] = useState('');

  const openEdit = (emp: EmployeeRecord) => {
    setEditing(emp);
    setEditLegalName(emp.legalName);
    setEditStatus(emp.employmentStatus);
    setEditDeptId(emp.department.id);
    setEditWorkCalId(emp.workingCalendar?.id ?? '');
    setEditHolCalId(emp.holidayCalendar?.id ?? '');
    setEditReason('');
    setFormError(null);
  };

  // Transfer state
  const [trDate, setTrDate] = useState(new Date().toISOString().slice(0, 10));
  const [trDeptId, setTrDeptId] = useState('');
  const [trDesigId, setTrDesigId] = useState('');
  const [trLocId, setTrLocId] = useState('');
  const [trEmpTypeId, setTrEmpTypeId] = useState('');
  const [trPolicyId, setTrPolicyId] = useState('');
  const [trManagerId, setTrManagerId] = useState('');
  const [trReason, setTrReason] = useState('');

  const openTransfer = (emp: EmployeeRecord) => {
    setTransferTarget(emp);
    setTrDate(new Date().toISOString().slice(0, 10));
    setTrDeptId(emp.department.id);
    setTrDesigId(emp.designation.id);
    setTrLocId(emp.location.id);
    setTrEmpTypeId(emp.employmentType.id);
    setTrPolicyId(emp.leavePolicy?.id ?? '');
    setTrManagerId(emp.managers.find((m) => m.relationshipType === 'PRIMARY')?.manager.id ?? '');
    setTrReason('');
    setFormError(null);
  };

  const transferMutation = useMutation({
    mutationFn: async () =>
      apiFetch(`/employees/${transferTarget!.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          effectiveDate: trDate,
          departmentId: trDeptId,
          designationId: trDesigId,
          locationId: trLocId,
          employmentTypeId: trEmpTypeId,
          leavePolicyId: trPolicyId || null,
          reportingManagerId: trManagerId || null,
          reason: trReason,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setTransferTarget(null);
      setInviteInfo('Effective-dated transfer completed and recorded in employment history.');
    },
    onError: (err) => setFormError(err instanceof ApiClientError ? err.message : 'Transfer failed'),
  });

  // Offboard state
  const [offLwd, setOffLwd] = useState(new Date().toISOString().slice(0, 10));
  const [offType, setOffType] = useState<'RESIGNED' | 'TERMINATED'>('RESIGNED');
  const [offLeaveAction, setOffLeaveAction] = useState<'CANCEL_ALL' | 'REVIEW_ONLY'>('CANCEL_ALL');
  const [offReassignApproverId, setOffReassignApproverId] = useState('');
  const [offNewManagerId, setOffNewManagerId] = useState('');
  const [offImmediateDeactivate, setOffImmediateDeactivate] = useState(false);
  const [offCreateEncash, setOffCreateEncash] = useState(false);
  const [offReason, setOffReason] = useState('');

  const offboardPreviewQuery = useQuery({
    queryKey: ['offboard-preview', offboardTarget?.id, offLwd],
    enabled: Boolean(offboardTarget) && /^\d{4}-\d{2}-\d{2}$/.test(offLwd),
    queryFn: async () =>
      (await apiFetch<OffboardPreview>(`/employees/${offboardTarget!.id}/offboard-preview?lastWorkingDate=${offLwd}`))
        .data,
  });

  const offboardMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{
        authDeactivatedImmediately: boolean;
        cancelledLeaveIds: string[];
        reassignedAssignmentIds: string[];
      }>(`/employees/${offboardTarget!.id}/offboard`, {
        method: 'POST',
        body: JSON.stringify({
          lastWorkingDate: offLwd,
          terminationType: offType,
          futureLeaveAction: offLeaveAction,
          reassignApprovalsToUserId: offReassignApproverId || null,
          newManagerForDirectReportsId: offNewManagerId || null,
          deactivateAuthImmediately: offImmediateDeactivate,
          createSettlementEncashment: offCreateEncash,
          reason: offReason,
        }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setOffboardTarget(null);
      setInviteInfo(
        `Employee offboarded. Cancelled ${res.data.cancelledLeaveIds.length} future leave(s), reassigned ${res.data.reassignedAssignmentIds.length} approval(s). Auth ${res.data.authDeactivatedImmediately ? 'deactivated immediately' : 'scheduled for deactivation after LWD'}.`,
      );
    },
    onError: (err) => setFormError(err instanceof ApiClientError ? err.message : 'Offboarding failed'),
  });

  const deactivationJobMutation = useMutation({
    mutationFn: async () =>
      (
        await apiFetch<{ checkedCount: number; deactivatedCount: number }>(
          '/employees/jobs/offboard-deactivate',
          { method: 'POST', body: JSON.stringify({}) },
        )
      ).data,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setInviteInfo(
        `Scheduled offboarding check complete: deactivated ${res.deactivatedCount} account(s) past Last Working Date.`,
      );
    },
    onError: (err) =>
      setInviteInfo(err instanceof ApiClientError ? err.message : 'Failed to run scheduled deactivations'),
  });

  // Rehire state
  const [rhDate, setRhDate] = useState(new Date().toISOString().slice(0, 10));
  const [rhNewEmpId, setRhNewEmpId] = useState('');
  const [rhStatus, setRhStatus] = useState<'ACTIVE' | 'PROBATION'>('ACTIVE');
  const [rhDeptId, setRhDeptId] = useState('');
  const [rhDesigId, setRhDesigId] = useState('');
  const [rhLocId, setRhLocId] = useState('');
  const [rhEmpTypeId, setRhEmpTypeId] = useState('');
  const [rhPolicyId, setRhPolicyId] = useState('');
  const [rhInitBalances, setRhInitBalances] = useState(true);
  const [rhSendInvite, setRhSendInvite] = useState(true);
  const [rhReason, setRhReason] = useState('');

  const openRehire = (emp: EmployeeRecord) => {
    setRehireTarget(emp);
    setRhDate(new Date().toISOString().slice(0, 10));
    setRhNewEmpId(emp.employeeId);
    setRhStatus('ACTIVE');
    setRhDeptId(emp.department.id);
    setRhDesigId(emp.designation.id);
    setRhLocId(emp.location.id);
    setRhEmpTypeId(emp.employmentType.id);
    setRhPolicyId(emp.leavePolicy?.id ?? '');
    setRhInitBalances(true);
    setRhSendInvite(true);
    setRhReason('');
    setFormError(null);
  };

  const rehireMutation = useMutation({
    mutationFn: async () =>
      (
        await apiFetch<{ devActivationToken?: string }>(`/employees/${rehireTarget!.id}/rehire`, {
          method: 'POST',
          body: JSON.stringify({
            rehireDate: rhDate,
            newEmployeeId: rhNewEmpId !== rehireTarget?.employeeId ? rhNewEmpId : undefined,
            employmentStatus: rhStatus,
            departmentId: rhDeptId,
            designationId: rhDesigId,
            locationId: rhLocId,
            employmentTypeId: rhEmpTypeId,
            leavePolicyId: rhPolicyId || null,
            initializeBalances: rhInitBalances,
            sendInvite: rhSendInvite,
            reason: rhReason,
          }),
        })
      ).data,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setRehireTarget(null);
      setInviteInfo(
        res.devActivationToken
          ? `Employee rehired (prior history preserved). Dev activation token: ${res.devActivationToken}`
          : 'Employee rehired with prior employment and leave history preserved.',
      );
    },
    onError: (err) => setFormError(err instanceof ApiClientError ? err.message : 'Rehire failed'),
  });

  return (
    <div className="space-y-4">
      {inviteInfo && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="font-mono text-xs break-all">{inviteInfo}</span>
          <Button variant="ghost" size="sm" onClick={() => setInviteInfo(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <Input
                className="pl-9"
                placeholder="Search name, ID, or email..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <Select
              className="w-44"
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Departments</option>
              {departmentsQuery.data?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Select
              className="w-40"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              {EMPLOYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            {canLifecycle && (
              <Button
                variant="outline"
                size="sm"
                disabled={deactivationJobMutation.isPending}
                onClick={() => deactivationJobMutation.mutate()}
              >
                <Clock className="h-4 w-4" />
                Run Due Deactivations
              </Button>
            )}
            {canWrite && (
              <Button
                onClick={() => {
                  setFormError(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Onboard Employee
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {employeesQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : employeesQuery.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load employees" onRetry={() => void employeesQuery.refetch()} />
          </div>
        ) : !employeesQuery.data?.data.length ? (
          <EmptyState
            title="No employees found"
            description="Try adjusting your filters or onboard a new employee."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Location / Policy</th>
                    <th className="px-4 py-3">Manager</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {employeesQuery.data.data.map((emp) => {
                    const primaryMgr = emp.managers.find((m) => m.relationshipType === 'PRIMARY')?.manager;
                    const isOffboarded =
                      emp.employmentStatus === 'RESIGNED' ||
                      emp.employmentStatus === 'TERMINATED' ||
                      emp.employmentStatus === 'NOTICE';
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{emp.legalName}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{emp.employeeId}</span> · {emp.officialEmail}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div>{emp.department.name}</div>
                          <div className="text-xs text-slate-500">{emp.designation.name}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{emp.location.name}</div>
                          <div className="text-xs text-slate-400">
                            {emp.leavePolicy?.name ?? 'No policy'} · {emp.workingCalendar?.code ?? 'No schedule'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{primaryMgr?.legalName ?? '—'}</td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              emp.employmentStatus === 'ACTIVE'
                                ? 'emerald'
                                : emp.employmentStatus === 'RESIGNED' || emp.employmentStatus === 'TERMINATED'
                                  ? 'rose'
                                  : 'amber'
                            }
                          >
                            {emp.employmentStatus}
                          </Badge>
                          {emp.lastWorkingDate && (
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              LWD: {emp.lastWorkingDate.slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setHistoryTarget(emp);
                                setHistoryTab('timeline');
                              }}
                              title="Employment history & balances"
                            >
                              <History className="h-4 w-4" />
                            </Button>
                            {canWrite && (
                              <Button variant="ghost" size="sm" onClick={() => openEdit(emp)} title="Edit employee">
                                <Pencil className="h-4 w-4" />
                              </Button>
                            )}
                            {canLifecycle && !isOffboarded && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openTransfer(emp)}
                                  title="Transfer employee"
                                >
                                  <ArrowRightLeft className="h-4 w-4 text-indigo-600" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setOffboardTarget(emp);
                                    setOffLwd(new Date().toISOString().slice(0, 10));
                                    setOffReason('');
                                    setFormError(null);
                                  }}
                                  title="Offboard employee"
                                >
                                  <UserMinus className="h-4 w-4 text-rose-600" />
                                </Button>
                              </>
                            )}
                            {canLifecycle && isOffboarded && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => openRehire(emp)}
                                title="Rehire employee"
                              >
                                <RotateCcw className="h-4 w-4 text-emerald-600" />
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
            {employeesQuery.data.meta && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {employeesQuery.data.meta.page} of {employeesQuery.data.meta.totalPages} (
                  {employeesQuery.data.meta.total} employees)
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= employeesQuery.data.meta.totalPages}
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

      {/* Onboard Employee Modal */}
      <Modal open={createOpen} title="Onboard New Employee" onClose={() => setCreateOpen(false)} maxWidth="max-w-2xl">
        <form onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Employee ID</Label>
              <Input {...createForm.register('employeeId')} placeholder="EMP-0010" />
            </div>
            <div>
              <Label>Legal Name</Label>
              <Input {...createForm.register('legalName')} />
            </div>
            <div>
              <Label>Official Email</Label>
              <Input {...createForm.register('officialEmail')} />
            </div>
            <div>
              <Label>Joining Date</Label>
              <Input type="date" {...createForm.register('joiningDate')} />
            </div>
            <div>
              <Label>Department</Label>
              <Select {...createForm.register('departmentId')}>
                <option value="">Select department...</option>
                {departmentsQuery.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Designation</Label>
              <Select {...createForm.register('designationId')}>
                <option value="">Select designation...</option>
                {designationsQuery.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Location</Label>
              <Select {...createForm.register('locationId')}>
                <option value="">Select location...</option>
                {locationsQuery.data?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Employment Type</Label>
              <Select {...createForm.register('employmentTypeId')}>
                <option value="">Select type...</option>
                {empTypesQuery.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Reporting Manager (Optional)</Label>
              <Select {...createForm.register('reportingManagerId')}>
                <option value="">None</option>
                {allEmployeesQuery.data?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.legalName} ({e.employeeId})
                  </option>
                ))}
              </Select>
            </div>
            {policiesQuery.data && (
              <div>
                <Label>Leave Policy (Optional)</Label>
                <Select {...createForm.register('leavePolicyId')}>
                  <option value="">Unassigned</option>
                  {policiesQuery.data.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div>
              <Label>Country</Label>
              <Input {...createForm.register('country')} />
            </div>
            <div>
              <Label>Timezone</Label>
              <Input {...createForm.register('timezone')} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" {...createForm.register('initializeBalances')} />
            Initialize prorated leave balances from policy upon onboarding
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Onboarding...' : 'Onboard & Invite'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Employee Modal */}
      <Modal open={Boolean(editing)} title={`Edit ${editing?.legalName ?? ''}`} onClose={() => setEditing(null)}>
        {editing && (
          <div className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {formError}
              </div>
            )}
            <div>
              <Label>Legal Name</Label>
              <Input value={editLegalName} onChange={(e) => setEditLegalName(e.target.value)} />
            </div>
            <div>
              <Label>Department</Label>
              <Select value={editDeptId} onChange={(e) => setEditDeptId(e.target.value)}>
                {departmentsQuery.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Employment Status</Label>
              <Select value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                {EMPLOYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </div>
            {workingCalsQuery.data && (
              <div>
                <Label>Working Calendar</Label>
                <Select value={editWorkCalId} onChange={(e) => setEditWorkCalId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {workingCalsQuery.data.map((wc) => (
                    <option key={wc.id} value={wc.id}>
                      {wc.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {holidayCalsQuery.data && (
              <div>
                <Label>Holiday Calendar</Label>
                <Select value={editHolCalId} onChange={(e) => setEditHolCalId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {holidayCalsQuery.data.map((hc) => (
                    <option key={hc.id} value={hc.id}>
                      {hc.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div>
              <Label>Change Reason</Label>
              <Input value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder="Audit reason" />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                onClick={() =>
                  updateMutation.mutate({
                    id: editing.id,
                    body: {
                      legalName: editLegalName,
                      departmentId: editDeptId,
                      employmentStatus: editStatus,
                      workScheduleId: editWorkCalId || null,
                      holidayCalendarId: editHolCalId || null,
                      reason: editReason || undefined,
                    },
                  })
                }
                disabled={updateMutation.isPending}
              >
                Save Changes
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Transfer Modal */}
      <Modal
        open={Boolean(transferTarget)}
        title={`Transfer Employee — ${transferTarget?.legalName ?? ''}`}
        onClose={() => setTransferTarget(null)}
        maxWidth="max-w-xl"
      >
        {transferTarget && (
          <div className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {formError}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Effective Date</Label>
                <Input type="date" value={trDate} onChange={(e) => setTrDate(e.target.value)} />
              </div>
              <div>
                <Label>Department</Label>
                <Select value={trDeptId} onChange={(e) => setTrDeptId(e.target.value)}>
                  {departmentsQuery.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Designation</Label>
                <Select value={trDesigId} onChange={(e) => setTrDesigId(e.target.value)}>
                  {designationsQuery.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Location</Label>
                <Select value={trLocId} onChange={(e) => setTrLocId(e.target.value)}>
                  {locationsQuery.data?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Employment Type</Label>
                <Select value={trEmpTypeId} onChange={(e) => setTrEmpTypeId(e.target.value)}>
                  {empTypesQuery.data?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Reporting Manager</Label>
                <Select value={trManagerId} onChange={(e) => setTrManagerId(e.target.value)}>
                  <option value="">None</option>
                  {allEmployeesQuery.data
                    ?.filter((e) => e.id !== transferTarget.id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.legalName} ({e.employeeId})
                      </option>
                    ))}
                </Select>
              </div>
              {policiesQuery.data && (
                <div className="sm:col-span-2">
                  <Label>Leave Policy</Label>
                  <Select value={trPolicyId} onChange={(e) => setTrPolicyId(e.target.value)}>
                    <option value="">Unassigned</option>
                    {policiesQuery.data.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
            <div>
              <Label>Transfer Reason (Required)</Label>
              <Textarea
                rows={2}
                value={trReason}
                onChange={(e) => setTrReason(e.target.value)}
                placeholder="Department reorganization / promotion / relocation..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setTransferTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={transferMutation.isPending || trReason.trim().length < 3}
                onClick={() => transferMutation.mutate()}
              >
                {transferMutation.isPending ? 'Transferring...' : 'Confirm Transfer'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Offboard Modal */}
      <Modal
        open={Boolean(offboardTarget)}
        title={`Offboard Employee — ${offboardTarget?.legalName ?? ''}`}
        onClose={() => setOffboardTarget(null)}
        maxWidth="max-w-2xl"
      >
        {offboardTarget && (
          <div className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {formError}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Last Working Date</Label>
                <Input type="date" value={offLwd} onChange={(e) => setOffLwd(e.target.value)} />
              </div>
              <div>
                <Label>Separation Type</Label>
                <Select
                  value={offType}
                  onChange={(e) => setOffType(e.target.value as 'RESIGNED' | 'TERMINATED')}
                >
                  <option value="RESIGNED">RESIGNED</option>
                  <option value="TERMINATED">TERMINATED</option>
                </Select>
              </div>
              <div>
                <Label>Post-LWD Leaves Action</Label>
                <Select
                  value={offLeaveAction}
                  onChange={(e) => setOffLeaveAction(e.target.value as 'CANCEL_ALL' | 'REVIEW_ONLY')}
                >
                  <option value="CANCEL_ALL">Cancel & Restore Balances</option>
                  <option value="REVIEW_ONLY">Flag for Review Only</option>
                </Select>
              </div>
            </div>

            {offboardPreviewQuery.isLoading ? (
              <LoadingSkeleton rows={3} />
            ) : offboardPreviewQuery.data ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-2">
                <div className="font-semibold text-slate-800">Offboarding Impact Summary</div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div>
                    Post-LWD Active Leaves: <strong>{offboardPreviewQuery.data.futureLeaves.length}</strong>
                  </div>
                  <div>
                    Pending Approvals Held: <strong>{offboardPreviewQuery.data.pendingApprovals.length}</strong>
                  </div>
                  <div>
                    Direct Reports: <strong>{offboardPreviewQuery.data.directReports.length}</strong>
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-2">
                  Settlement ({offboardPreviewQuery.data.settlementPreview.leaveYear}):{' '}
                  <strong>{offboardPreviewQuery.data.settlementPreview.totalAvailableDays.toFixed(2)}d</strong>{' '}
                  available,{' '}
                  <strong className="text-emerald-700">
                    {offboardPreviewQuery.data.settlementPreview.totalEncashableDays.toFixed(2)}d
                  </strong>{' '}
                  encashable,{' '}
                  <strong className="text-rose-700">
                    {offboardPreviewQuery.data.settlementPreview.totalNegativeRecoveryDays.toFixed(2)}d
                  </strong>{' '}
                  negative recovery.
                </div>
              </div>
            ) : null}

            {offboardPreviewQuery.data && offboardPreviewQuery.data.pendingApprovals.length > 0 && (
              <div>
                <Label>Reassign Pending Approvals To (Required)</Label>
                <Select
                  value={offReassignApproverId}
                  onChange={(e) => setOffReassignApproverId(e.target.value)}
                >
                  <option value="">Select active replacement approver...</option>
                  {approversQuery.data
                    ?.filter((u) => u.userId !== offboardTarget.user.id)
                    .map((u) => (
                      <option key={u.userId} value={u.userId}>
                        {u.legalName} ({u.officialEmail})
                      </option>
                    ))}
                </Select>
              </div>
            )}

            {offboardPreviewQuery.data && offboardPreviewQuery.data.directReports.length > 0 && (
              <div>
                <Label>Reassign Direct Reports To (Optional)</Label>
                <Select value={offNewManagerId} onChange={(e) => setOffNewManagerId(e.target.value)}>
                  <option value="">Keep unchanged</option>
                  {allEmployeesQuery.data
                    ?.filter((e) => e.id !== offboardTarget.id)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.legalName} ({e.employeeId})
                      </option>
                    ))}
                </Select>
              </div>
            )}

            <div className="space-y-1.5 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={offImmediateDeactivate}
                  onChange={(e) => setOffImmediateDeactivate(e.target.checked)}
                />
                Deactivate authentication & revoke sessions immediately (otherwise scheduled for end of LWD)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={offCreateEncash}
                  onChange={(e) => setOffCreateEncash(e.target.checked)}
                />
                Create pending encashment request(s) for eligible settlement days
              </label>
            </div>

            <div>
              <Label>Offboarding Reason (Required)</Label>
              <Textarea
                rows={2}
                value={offReason}
                onChange={(e) => setOffReason(e.target.value)}
                placeholder="Resignation accepted / end of contract..."
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOffboardTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={
                  offboardMutation.isPending ||
                  offReason.trim().length < 3 ||
                  ((offboardPreviewQuery.data?.pendingApprovals.length ?? 0) > 0 && !offReassignApproverId)
                }
                onClick={() => offboardMutation.mutate()}
              >
                {offboardMutation.isPending ? 'Processing...' : 'Confirm Offboarding'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Rehire Modal */}
      <Modal
        open={Boolean(rehireTarget)}
        title={`Rehire Employee — ${rehireTarget?.legalName ?? ''}`}
        onClose={() => setRehireTarget(null)}
        maxWidth="max-w-xl"
      >
        {rehireTarget && (
          <div className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {formError}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Rehire Date</Label>
                <Input type="date" value={rhDate} onChange={(e) => setRhDate(e.target.value)} />
              </div>
              <div>
                <Label>Employee ID</Label>
                <Input value={rhNewEmpId} onChange={(e) => setRhNewEmpId(e.target.value)} />
              </div>
              <div>
                <Label>New Status</Label>
                <Select
                  value={rhStatus}
                  onChange={(e) => setRhStatus(e.target.value as 'ACTIVE' | 'PROBATION')}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PROBATION">PROBATION</option>
                </Select>
              </div>
              <div>
                <Label>Department</Label>
                <Select value={rhDeptId} onChange={(e) => setRhDeptId(e.target.value)}>
                  {departmentsQuery.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Designation</Label>
                <Select value={rhDesigId} onChange={(e) => setRhDesigId(e.target.value)}>
                  {designationsQuery.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Location</Label>
                <Select value={rhLocId} onChange={(e) => setRhLocId(e.target.value)}>
                  {locationsQuery.data?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Employment Type</Label>
                <Select value={rhEmpTypeId} onChange={(e) => setRhEmpTypeId(e.target.value)}>
                  {empTypesQuery.data?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </div>
              {policiesQuery.data && (
                <div>
                  <Label>Leave Policy</Label>
                  <Select value={rhPolicyId} onChange={(e) => setRhPolicyId(e.target.value)}>
                    <option value="">Unassigned</option>
                    {policiesQuery.data.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
            <div className="space-y-1.5 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rhInitBalances}
                  onChange={(e) => setRhInitBalances(e.target.checked)}
                />
                Initialize prorated leave balances from rehire date
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rhSendInvite}
                  onChange={(e) => setRhSendInvite(e.target.checked)}
                />
                Send fresh account activation invite
              </label>
            </div>
            <div>
              <Label>Rehire Reason (Required)</Label>
              <Textarea
                rows={2}
                value={rhReason}
                onChange={(e) => setRhReason(e.target.value)}
                placeholder="Rehired as Senior Engineer..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRehireTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={rehireMutation.isPending || rhReason.trim().length < 3}
                onClick={() => rehireMutation.mutate()}
              >
                {rehireMutation.isPending ? 'Rehiring...' : 'Confirm Rehire'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* History & Balances Modal */}
      <Modal
        open={Boolean(historyTarget)}
        title={`Employee Record — ${historyTarget?.legalName ?? ''}`}
        onClose={() => setHistoryTarget(null)}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex gap-2 border-b border-slate-200 pb-2">
            <Button
              size="sm"
              variant={historyTab === 'timeline' ? 'primary' : 'outline'}
              onClick={() => setHistoryTab('timeline')}
            >
              Employment Timeline
            </Button>
            <Button
              size="sm"
              variant={historyTab === 'balances' ? 'primary' : 'outline'}
              onClick={() => setHistoryTab('balances')}
            >
              Leave Balances
            </Button>
          </div>

          {historyTab === 'timeline' ? (
            historyQuery.isLoading ? (
              <LoadingSkeleton rows={3} />
            ) : (
              <div className="space-y-3">
                {historyQuery.data?.map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <Badge
                        tone={
                          item.changeType === 'OFFBOARDED' || item.changeType === 'AUTH_DEACTIVATED'
                            ? 'rose'
                            : item.changeType === 'REHIRED' || item.changeType === 'ONBOARDED'
                              ? 'emerald'
                              : 'indigo'
                        }
                      >
                        {item.changeType}
                      </Badge>
                      <span className="font-mono text-xs text-slate-500">{item.effectiveDate.slice(0, 10)}</span>
                    </div>
                    {item.reason && <p className="mt-1.5 text-xs text-slate-600">{item.reason}</p>}
                  </div>
                ))}
              </div>
            )
          ) : empBalancesQuery.isLoading ? (
            <LoadingSkeleton rows={3} />
          ) : (
            <div className="space-y-2">
              {empBalancesQuery.data?.balances.map((b) => (
                <div
                  key={b.leaveTypeId}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{b.leaveType.name}</span>{' '}
                    <span className="text-slate-400">({b.leaveType.code})</span>
                  </div>
                  <div className="font-mono">
                    Avail: <strong>{b.availableBalance.toFixed(2)}d</strong> · Used: {b.consumed.toFixed(2)}d
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
