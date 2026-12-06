import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { History, Pencil, Plus, Search } from 'lucide-react';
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
});

export function EmployeesPage() {
  const { hasPermission } = useAuth();
  const canWrite = hasPermission(PERMISSIONS.EMPLOYEE_WRITE);
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeRecord | null>(null);
  const [historyTarget, setHistoryTarget] = useState<EmployeeRecord | null>(null);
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

  const createForm = useForm<z.infer<typeof createEmpSchema>>({
    resolver: zodResolver(createEmpSchema),
    defaultValues: {
      employmentStatus: 'ACTIVE',
      country: 'United States',
      timezone: 'America/New_York',
      joiningDate: new Date().toISOString().slice(0, 10),
    },
  });

  const createMutation = useMutation({
    mutationFn: async (values: z.infer<typeof createEmpSchema>) =>
      (
        await apiFetch<{ employee: EmployeeRecord; devActivationToken?: string }>('/employees', {
          method: 'POST',
          body: JSON.stringify({
            ...values,
            reportingManagerId: values.reportingManagerId || null,
          }),
        })
      ).data,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setCreateOpen(false);
      createForm.reset();
      setFormError(null);
      if (data.devActivationToken) {
        setInviteInfo(`Employee created. Dev activation token: ${data.devActivationToken}`);
      } else {
        setInviteInfo('Employee created and invitation issued.');
      }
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
          {canWrite && (
            <Button
              onClick={() => {
                setFormError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Add Employee
            </Button>
          )}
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
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3">Manager</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {employeesQuery.data.data.map((emp) => {
                    const primaryMgr = emp.managers.find((m) => m.relationshipType === 'PRIMARY')?.manager;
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
                          <Badge tone={emp.employmentStatus === 'ACTIVE' ? 'emerald' : 'amber'}>
                            {emp.employmentStatus}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setHistoryTarget(emp)}
                              title="Employment history"
                            >
                              <History className="h-4 w-4" />
                            </Button>
                            {canWrite && (
                              <Button variant="ghost" size="sm" onClick={() => openEdit(emp)} title="Edit employee">
                                <Pencil className="h-4 w-4" />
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

      {/* Create Employee Modal */}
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
              <Label>Country</Label>
              <Input {...createForm.register('country')} />
            </div>
            <div>
              <Label>Timezone</Label>
              <Input {...createForm.register('timezone')} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create & Invite'}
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

      {/* History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        title={`Employment History — ${historyTarget?.legalName ?? ''}`}
        onClose={() => setHistoryTarget(null)}
      >
        {historyQuery.isLoading ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <div className="space-y-3">
            {historyQuery.data?.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex items-center justify-between">
                  <Badge tone="indigo">{item.changeType}</Badge>
                  <span className="font-mono text-xs text-slate-500">{item.effectiveDate.slice(0, 10)}</span>
                </div>
                {item.reason && <p className="mt-1.5 text-xs text-slate-600">{item.reason}</p>}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
