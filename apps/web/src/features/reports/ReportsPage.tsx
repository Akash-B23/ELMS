import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { PERMISSIONS, type ExportFormat, type ExportReportType } from '@elms/shared';
import { apiDownloadFile, apiFetch, ApiClientError } from '../../lib/api-client';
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
  Select,
} from '../../components/ui/primitives';

type ReportTab =
  | 'trends'
  | 'personal'
  | 'utilization'
  | 'team'
  | 'departments'
  | 'pending'
  | 'encashment'
  | 'exports';

interface DepartmentOption {
  id: string;
  name: string;
  code: string;
}

interface LocationOption {
  id: string;
  name: string;
  code: string;
}

interface LeaveTypeOption {
  id: string;
  code: string;
  name: string;
  displayColor: string;
}

interface PersonalStatementData {
  leaveYear: number;
  employee: {
    id: string;
    employeeId: string;
    legalName: string;
    officialEmail: string;
    employmentStatus: string;
    department: { name: string; code: string } | null;
    designation: { name: string; code: string } | null;
    location: { name: string; code: string } | null;
  };
  summary: {
    openingBalance: number;
    accrued: number;
    carryForward: number;
    adjusted: number;
    entitled: number;
    pendingReserved: number;
    consumed: number;
    expired: number;
    encashed: number;
    availableBalance: number;
    utilizationPct: number;
    allReconciled: boolean;
    applicationsCount: number;
    transactionsCount: number;
  };
  balances: Array<{
    leaveTypeId: string;
    leaveType: { id: string; code: string; name: string; displayColor: string; category: string; isPaid: boolean };
    openingBalance: number;
    accrued: number;
    carryForward: number;
    adjusted: number;
    entitled: number;
    pendingReserved: number;
    consumed: number;
    expired: number;
    encashed: number;
    availableBalance: number;
    utilizationPct: number;
    reconciled: boolean;
  }>;
  transactions: Array<{
    id: string;
    createdAt: string;
    txType: string;
    amount: number;
    balanceAfter: number;
    reason: string;
    referenceNumber: string | null;
    leaveType: { code: string; name: string; displayColor: string };
  }>;
}

interface UtilizationReportData {
  leaveYear: number;
  scope: string;
  summary: {
    totalOpening: number;
    totalAccrued: number;
    totalCarryForward: number;
    totalAdjusted: number;
    totalEntitled: number;
    totalPendingReserved: number;
    totalConsumed: number;
    totalExpired: number;
    totalEncashed: number;
    totalAvailable: number;
    paidDays: number;
    unpaidDays: number;
    wfhDays: number;
    employeeCount: number;
    accountCount: number;
    overallUtilizationPct: number;
    reconciled: boolean;
  };
  items: Array<{
    accountId: string;
    employee: {
      id: string;
      employeeId: string;
      legalName: string;
      department: { name: string; code: string };
      location: { name: string; code: string };
    };
    leaveType: { id: string; code: string; name: string; displayColor: string; category: string; isPaid: boolean };
    openingBalance: number;
    accrued: number;
    carryForward: number;
    adjusted: number;
    entitled: number;
    pendingReserved: number;
    consumed: number;
    availableBalance: number;
    utilizationPct: number;
  }>;
}

interface TeamUtilizationData {
  leaveYear: number;
  window: { fromDate: string; toDate: string };
  summary: {
    teamCount: number;
    totalEntitled: number;
    totalConsumed: number;
    totalPendingReserved: number;
    totalAvailable: number;
    teamUtilizationPct: number;
    overlappingDaysCount: number;
    upcomingAbsencesCount: number;
  };
  members: Array<{
    employeeId: string;
    employeeCode: string;
    legalName: string;
    department: { name: string; code: string };
    designation: { name: string };
    entitled: number;
    consumed: number;
    pendingReserved: number;
    availableBalance: number;
    utilizationPct: number;
    upcomingLeavesCount: number;
  }>;
  overlaps: Array<{
    date: string;
    overlapCount: number;
    employees: Array<{
      employeeId: string;
      employeeCode: string;
      employeeName: string;
      leaveTypeCode: string;
      referenceNumber: string;
      status: string;
    }>;
  }>;
  upcomingAbsences: Array<{
    id: string;
    referenceNumber: string;
    startDate: string;
    endDate: string;
    deductibleUnits: number;
    status: string;
    reason: string;
    employee: { id: string; employeeId: string; legalName: string };
    leaveType: { code: string; name: string; displayColor: string };
  }>;
}

interface DepartmentSummaryData {
  leaveYear: number;
  summary: {
    headcount: number;
    entitled: number;
    consumed: number;
    pendingReserved: number;
    availableBalance: number;
    paidDays: number;
    unpaidDays: number;
    wfhDays: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
    departmentCount: number;
    overallUtilizationPct: number;
    reconciled: boolean;
  };
  departments: Array<{
    departmentId: string;
    departmentCode: string;
    departmentName: string;
    headcount: number;
    entitled: number;
    consumed: number;
    pendingReserved: number;
    availableBalance: number;
    paidDays: number;
    unpaidDays: number;
    wfhDays: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
    utilizationPct: number;
    reconciled: boolean;
  }>;
}

interface AbsenceTrendsData {
  leaveYear: number;
  summary: {
    totalApplications: number;
    approvedApplications: number;
    pendingApplications: number;
    rejectedApplications: number;
    cancelledApplications: number;
    paidDays: number;
    unpaidDays: number;
    wfhDays: number;
    ledgerConsumed: number;
    ledgerPendingReserved: number;
  };
  annualComparison: Array<{ year: number; paidDays: number; unpaidDays: number }>;
  monthlyTrends: Array<{
    month: number;
    label: string;
    paidDays: number;
    unpaidDays: number;
    wfhDays: number;
    approvedCount: number;
    pendingCount: number;
    rejectedCount: number;
  }>;
  byLeaveType: Array<{
    leaveTypeId: string;
    code: string;
    name: string;
    displayColor: string;
    approvedUnits: number;
    pendingUnits: number;
    approvedCount: number;
  }>;
}

interface PendingApprovalsReportData {
  summary: {
    totalPendingCount: number;
    overdueCount: number;
    onTimeCount: number;
    avgAgeHours: number;
    totalPendingDays: number;
  };
  byApprover: Array<{
    approverUserId: string;
    approverName: string;
    pendingCount: number;
    overdueCount: number;
  }>;
  items: Array<{
    leaveApplicationId: string;
    referenceNumber: string;
    status: string;
    startDate: string;
    endDate: string;
    workingDays: number;
    deductibleUnits: number;
    submittedAt: string;
    ageHours: number;
    dueAt: string | null;
    isOverdue: boolean;
    employee: { employeeId: string; legalName: string; department: { name: string } };
    leaveType: { code: string; name: string; displayColor: string };
    pendingApprovers: Array<{ assignmentId: string; stepOrder: number; approverName: string }>;
  }>;
}

interface EncashmentReportData {
  leaveYear: number;
  summary: {
    totalEntitled: number;
    totalCarryForward: number;
    totalExpired: number;
    totalEncashedLedger: number;
    totalAvailable: number;
    pendingRequestsCount: number;
    pendingRequestedDays: number;
    approvedDays: number;
    exportedDays: number;
  };
  byLeaveType: Array<{
    leaveTypeId: string;
    code: string;
    name: string;
    displayColor: string;
    entitled: number;
    carryForward: number;
    expired: number;
    encashed: number;
    consumed: number;
    availableBalance: number;
  }>;
  items: Array<{
    id: string;
    leaveYear: number;
    daysRequested: number;
    daysApproved: number | null;
    status: string;
    payrollBatchRef: string | null;
    createdAt: string;
    employee: { employeeId: string; legalName: string; department: { name: string } };
    leaveType: { code: string; name: string };
  }>;
}

interface ExportJobRow {
  id: string;
  reportType: ExportReportType;
  format: ExportFormat;
  scope: string;
  status: string;
  fileName: string | null;
  sizeBytes: number | null;
  rowCount: number | null;
  createdAt: string;
  completedAt: string | null;
  errorMessage: string | null;
}

const TAB_TO_REPORT_TYPE: Record<Exclude<ReportTab, 'exports'>, ExportReportType> = {
  trends: 'ABSENCE_TRENDS',
  personal: 'PERSONAL_STATEMENT',
  utilization: 'UTILIZATION',
  team: 'TEAM_UTILIZATION',
  departments: 'DEPARTMENT_SUMMARY',
  pending: 'PENDING_APPROVALS',
  encashment: 'ENCASHMENT',
};

export function ReportsPage() {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const reportScope = user?.permissions[PERMISSIONS.REPORT_READ] ?? 'SELF';
  const isOrgOrDept =
    reportScope === 'ORGANIZATION' || reportScope === 'LOCATION' || reportScope === 'DEPARTMENT';
  const isManagerOrAbove = reportScope === 'TEAM' || isOrgOrDept;

  const [tab, setTab] = useState<ReportTab>(isOrgOrDept ? 'trends' : isManagerOrAbove ? 'team' : 'personal');
  const [year, setYear] = useState<number>(2026);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [locationId, setLocationId] = useState<string>('');
  const [leaveTypeId, setLeaveTypeId] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [sortBy, setSortBy] = useState<string>('employeeName');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [overdueOnly, setOverdueOnly] = useState<boolean>(false);
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [banner, setBanner] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);

  const canListStructure = hasPermission(PERMISSIONS.EMPLOYEE_READ);

  const deptsQuery = useQuery({
    queryKey: ['structure-departments'],
    enabled: canListStructure && isOrgOrDept,
    queryFn: async () => (await apiFetch<DepartmentOption[]>('/admin/structure/departments')).data,
  });

  const locsQuery = useQuery({
    queryKey: ['structure-locations'],
    enabled: canListStructure && isOrgOrDept,
    queryFn: async () => (await apiFetch<LocationOption[]>('/admin/structure/locations')).data,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['leave-types-active'],
    queryFn: async () => (await apiFetch<LeaveTypeOption[]>('/leave-types')).data,
  });

  const commonQueryParams = useMemo(() => {
    const p = new URLSearchParams();
    p.set('year', String(year));
    if (departmentId) p.set('departmentId', departmentId);
    if (locationId) p.set('locationId', locationId);
    if (leaveTypeId) p.set('leaveTypeId', leaveTypeId);
    return p;
  }, [year, departmentId, locationId, leaveTypeId]);

  const trendsQuery = useQuery({
    queryKey: ['reports-trends', year, departmentId, locationId, leaveTypeId],
    enabled: tab === 'trends',
    queryFn: async () =>
      (await apiFetch<AbsenceTrendsData>(`/reports/absence-trends?${commonQueryParams.toString()}`)).data,
  });

  const personalQuery = useQuery({
    queryKey: ['reports-personal', year, leaveTypeId],
    enabled: tab === 'personal',
    queryFn: async () => {
      const p = new URLSearchParams({ year: String(year) });
      if (leaveTypeId) p.set('leaveTypeId', leaveTypeId);
      return (await apiFetch<PersonalStatementData>(`/reports/personal-statement?${p.toString()}`)).data;
    },
  });

  const utilizationQuery = useQuery({
    queryKey: ['reports-utilization', year, departmentId, locationId, leaveTypeId, search, page, sortBy, sortOrder],
    enabled: tab === 'utilization',
    queryFn: async () => {
      const p = new URLSearchParams(commonQueryParams);
      p.set('page', String(page));
      p.set('limit', '15');
      p.set('sortBy', sortBy);
      p.set('sortOrder', sortOrder);
      if (search.trim()) p.set('search', search.trim());
      return apiFetch<UtilizationReportData>(`/reports/utilization?${p.toString()}`);
    },
  });

  const teamQuery = useQuery({
    queryKey: ['reports-team', year, leaveTypeId, search, fromDate, toDate],
    enabled: tab === 'team' && isManagerOrAbove,
    queryFn: async () => {
      const p = new URLSearchParams({ year: String(year) });
      if (leaveTypeId) p.set('leaveTypeId', leaveTypeId);
      if (search.trim()) p.set('search', search.trim());
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      return (await apiFetch<TeamUtilizationData>(`/reports/team-utilization?${p.toString()}`)).data;
    },
  });

  const deptSummaryQuery = useQuery({
    queryKey: ['reports-dept-summary', year, locationId, leaveTypeId],
    enabled: tab === 'departments' && isOrgOrDept,
    queryFn: async () => {
      const p = new URLSearchParams({ year: String(year) });
      if (locationId) p.set('locationId', locationId);
      if (leaveTypeId) p.set('leaveTypeId', leaveTypeId);
      return (await apiFetch<DepartmentSummaryData>(`/reports/department-summary?${p.toString()}`)).data;
    },
  });

  const pendingQuery = useQuery({
    queryKey: ['reports-pending', departmentId, locationId, leaveTypeId, overdueOnly, page],
    enabled: tab === 'pending' && isManagerOrAbove,
    queryFn: async () => {
      const p = new URLSearchParams({ page: String(page), limit: '15' });
      if (departmentId) p.set('departmentId', departmentId);
      if (locationId) p.set('locationId', locationId);
      if (leaveTypeId) p.set('leaveTypeId', leaveTypeId);
      if (overdueOnly) p.set('overdueOnly', 'true');
      return apiFetch<PendingApprovalsReportData>(`/reports/pending-approvals?${p.toString()}`);
    },
  });

  const encashmentQuery = useQuery({
    queryKey: ['reports-encashment', year, departmentId, locationId, leaveTypeId, page],
    enabled: tab === 'encashment' && isOrgOrDept,
    queryFn: async () => {
      const p = new URLSearchParams(commonQueryParams);
      p.set('page', String(page));
      p.set('limit', '15');
      return apiFetch<EncashmentReportData>(`/reports/encashment?${p.toString()}`);
    },
  });

  const exportsListQuery = useQuery({
    queryKey: ['reports-exports', page],
    enabled: tab === 'exports',
    queryFn: async () => apiFetch<ExportJobRow[]>(`/reports/exports?page=${page}&limit=15`),
  });

  const exportMutation = useMutation({
    mutationFn: async (params: { reportType: ExportReportType; format: ExportFormat }) => {
      const res = await apiFetch<{ job: ExportJobRow; downloadUrl: string }>('/reports/export', {
        method: 'POST',
        body: JSON.stringify({
          reportType: params.reportType,
          format: params.format,
          async: false,
          filters: {
            year,
            ...(departmentId ? { departmentId } : {}),
            ...(locationId ? { locationId } : {}),
            ...(leaveTypeId ? { leaveTypeId } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(fromDate ? { fromDate } : {}),
            ...(toDate ? { toDate } : {}),
            ...(overdueOnly ? { overdueOnly: true } : {}),
          },
        }),
      });
      return res.data;
    },
    onSuccess: async (data) => {
      setBanner({
        tone: 'emerald',
        text: `Generated ${data.job.format} export (${data.job.rowCount ?? 0} rows). Downloading now...`,
      });
      await queryClient.invalidateQueries({ queryKey: ['reports-exports'] });
      if (data.job.status === 'COMPLETED' && data.job.fileName) {
        await apiDownloadFile(`/reports/exports/${data.job.id}/download`, data.job.fileName);
      }
    },
    onError: (err) => {
      setBanner({
        tone: 'rose',
        text: err instanceof ApiClientError ? err.message : 'Export failed',
      });
    },
  });

  const activeExportType: ExportReportType =
    tab === 'exports' ? 'UTILIZATION' : TAB_TO_REPORT_TYPE[tab];

  const tabs: Array<{ id: ReportTab; label: string; icon: React.ComponentType<{ className?: string }>; visible: boolean }> = [
    { id: 'trends', label: 'Trends & Analytics', icon: TrendingUp, visible: true },
    { id: 'personal', label: 'Personal Statement', icon: Wallet, visible: true },
    { id: 'utilization', label: 'Balance & Utilization', icon: BarChart3, visible: true },
    { id: 'team', label: 'Team & Overlaps', icon: Users, visible: isManagerOrAbove },
    { id: 'departments', label: 'Departments', icon: Building2, visible: isOrgOrDept },
    { id: 'pending', label: 'Pending & SLA', icon: Clock, visible: isManagerOrAbove },
    { id: 'encashment', label: 'Carry-Forward & Encashment', icon: FileSpreadsheet, visible: isOrgOrDept },
    { id: 'exports', label: 'Export Jobs', icon: Download, visible: true },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Global Controls */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">Reporting & Analytics</h2>
                <Badge tone="indigo">Scope: {reportScope}</Badge>
              </div>
              <p className="text-xs text-slate-500">
                Ledger-reconciled utilization statements, absence trends, SLA bottlenecks, and CSV/PDF exports.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate({ reportType: activeExportType, format: 'CSV' })}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export CSV
            </Button>
            <Button
              size="sm"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate({ reportType: activeExportType, format: 'PDF' })}
            >
              <FileText className="h-4 w-4" />
              Export PDF
            </Button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <Label>Leave Year</Label>
            <Select
              value={String(year)}
              onChange={(e) => {
                setYear(Number(e.target.value));
                setPage(1);
              }}
            >
              {[2024, 2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>Leave Type</Label>
            <Select
              value={leaveTypeId}
              onChange={(e) => {
                setLeaveTypeId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Leave Types</option>
              {(leaveTypesQuery.data ?? []).map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.name} ({lt.code})
                </option>
              ))}
            </Select>
          </div>

          {isOrgOrDept && (
            <div>
              <Label>Department</Label>
              <Select
                value={departmentId}
                onChange={(e) => {
                  setDepartmentId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Departments</option>
                {(deptsQuery.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {isOrgOrDept && (
            <div>
              <Label>Location</Label>
              <Select
                value={locationId}
                onChange={(e) => {
                  setLocationId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Locations</option>
                {(locsQuery.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {(tab === 'utilization' || tab === 'team') && (
            <div>
              <Label>Employee Search</Label>
              <Input
                placeholder="Name or ID..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
          {tabs
            .filter((t) => t.visible)
            .map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
        </div>
      </Card>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            banner.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB: TRENDS & ANALYTICS */}
      {tab === 'trends' && (
        <>
          {trendsQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : trendsQuery.isError || !trendsQuery.data ? (
            <ErrorState message="Unable to load absence trends" onRetry={() => void trendsQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard label="Paid Leave Days" value={trendsQuery.data.summary.paidDays.toFixed(2)} sub="Approved paid units" />
                <KpiCard label="Unpaid Leave Days" value={trendsQuery.data.summary.unpaidDays.toFixed(2)} sub="LOP / unpaid units" />
                <KpiCard label="WFH Days" value={trendsQuery.data.summary.wfhDays.toFixed(2)} sub="Separate WFH category" />
                <KpiCard label="Pending / Rejected" value={`${trendsQuery.data.summary.pendingApplications} / ${trendsQuery.data.summary.rejectedApplications}`} sub={`${trendsQuery.data.summary.totalApplications} total requests`} />
                <KpiCard label="Ledger Consumed" value={trendsQuery.data.summary.ledgerConsumed.toFixed(2)} sub={`Reserved: ${trendsQuery.data.summary.ledgerPendingReserved.toFixed(2)} d`} />
              </div>

              <div className="grid gap-6 lg:grid-cols-3">
                <Card className="p-5 lg:col-span-2">
                  <h3 className="mb-1 text-sm font-semibold text-slate-900">
                    Monthly Paid vs Unpaid vs WFH Trends ({trendsQuery.data.leaveYear})
                  </h3>
                  <p className="mb-4 text-xs text-slate-500">
                    Approved leave units attributed accurately by day across calendar months.
                  </p>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={trendsQuery.data.monthlyTrends}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="paidDays" name="Paid Leave" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="unpaidDays" name="Unpaid / LOP" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="wfhDays" name="WFH" fill="#10b981" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="p-5">
                  <h3 className="mb-1 text-sm font-semibold text-slate-900">Leave Type Breakdown</h3>
                  <p className="mb-4 text-xs text-slate-500">Approved units by leave type</p>
                  {trendsQuery.data.byLeaveType.filter((x) => x.approvedUnits > 0).length === 0 ? (
                    <EmptyState title="No approved leaves yet" description="Approved leave distribution will appear here once requests are approved." />
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={trendsQuery.data.byLeaveType.filter((x) => x.approvedUnits > 0)}
                            dataKey="approvedUnits"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            outerRadius={82}
                            label={(entry: { code?: string; value?: number }) =>
                              `${entry.code ?? ''}: ${Number(entry.value ?? 0).toFixed(1)}`
                            }
                          >
                            {trendsQuery.data.byLeaveType
                              .filter((x) => x.approvedUnits > 0)
                              .map((entry) => (
                                <Cell key={entry.leaveTypeId} fill={entry.displayColor || '#4f46e5'} />
                              ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </Card>
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB: PERSONAL STATEMENT */}
      {tab === 'personal' && (
        <>
          {personalQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : personalQuery.isError || !personalQuery.data ? (
            <ErrorState message="Unable to load personal statement" onRetry={() => void personalQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Total Entitled" value={personalQuery.data.summary.entitled.toFixed(2)} sub="Opening + Accrued + CF + Adj" />
                <KpiCard label="Consumed" value={personalQuery.data.summary.consumed.toFixed(2)} sub={`${personalQuery.data.summary.utilizationPct.toFixed(1)}% utilized`} />
                <KpiCard label="Pending Reserved" value={personalQuery.data.summary.pendingReserved.toFixed(2)} sub="Locked on pending requests" />
                <KpiCard
                  label="Available Balance"
                  value={personalQuery.data.summary.availableBalance.toFixed(2)}
                  sub={personalQuery.data.summary.allReconciled ? '100% Ledger Reconciled' : 'Reconciliation check needed'}
                  badge={personalQuery.data.summary.allReconciled ? 'Reconciled' : 'Mismatch'}
                />
              </div>

              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {personalQuery.data.employee.legalName} ({personalQuery.data.employee.employeeId}) — {personalQuery.data.leaveYear} Statement
                    </h3>
                    <p className="text-xs text-slate-500">
                      {personalQuery.data.employee.department?.name} • {personalQuery.data.employee.location?.name}
                    </p>
                  </div>
                  <Badge tone={personalQuery.data.summary.allReconciled ? 'emerald' : 'rose'}>
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                    {personalQuery.data.summary.allReconciled ? 'Ledger Reconciled 100%' : 'Delta Detected'}
                  </Badge>
                </div>

                {personalQuery.data.balances.length === 0 ? (
                  <EmptyState title="No balance accounts" description="No leave balance accounts exist for the selected year." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3 text-left">Leave Type</th>
                          <th className="px-3 py-3 text-right">Opening</th>
                          <th className="px-3 py-3 text-right">Accrued</th>
                          <th className="px-3 py-3 text-right">Carry Fwd</th>
                          <th className="px-3 py-3 text-right">Adjusted</th>
                          <th className="px-3 py-3 text-right">Reserved</th>
                          <th className="px-3 py-3 text-right">Consumed</th>
                          <th className="px-3 py-3 text-right">Expired</th>
                          <th className="px-3 py-3 text-right">Encashed</th>
                          <th className="px-4 py-3 text-right">Available</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {personalQuery.data.balances.map((b) => (
                          <tr key={b.leaveTypeId} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-medium text-slate-900">
                              <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: b.leaveType.displayColor }} />
                              {b.leaveType.name}
                            </td>
                            <td className="px-3 py-3 text-right font-mono">{b.openingBalance.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono">{b.accrued.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono">{b.carryForward.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono">{b.adjusted.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono text-amber-700">{b.pendingReserved.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono text-indigo-700">{b.consumed.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono">{b.expired.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right font-mono">{b.encashed.toFixed(2)}</td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{b.availableBalance.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB: BALANCE & UTILIZATION */}
      {tab === 'utilization' && (
        <>
          {utilizationQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : utilizationQuery.isError || !utilizationQuery.data ? (
            <ErrorState message="Unable to load utilization report" onRetry={() => void utilizationQuery.refetch()} />
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard label="Employees" value={String(utilizationQuery.data.data.summary.employeeCount)} sub={`${utilizationQuery.data.data.summary.accountCount} accounts`} />
                <KpiCard label="Total Entitled" value={utilizationQuery.data.data.summary.totalEntitled.toFixed(2)} sub="All scoped balances" />
                <KpiCard label="Consumed" value={utilizationQuery.data.data.summary.totalConsumed.toFixed(2)} sub={`${utilizationQuery.data.data.summary.overallUtilizationPct.toFixed(1)}% utilization`} />
                <KpiCard label="Available" value={utilizationQuery.data.data.summary.totalAvailable.toFixed(2)} sub={`Reserved: ${utilizationQuery.data.data.summary.totalPendingReserved.toFixed(2)}`} />
                <KpiCard
                  label="Reconciliation"
                  value={utilizationQuery.data.data.summary.reconciled ? '100% Exact' : 'Check'}
                  sub="Matches ledger formula"
                />
              </div>

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
                  <h3 className="text-sm font-semibold text-slate-900">Employee Balance & Utilization Ledger</h3>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-500">Sort by:</span>
                    <Select
                      className="h-8 w-40 text-xs"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                    >
                      <option value="employeeName">Employee Name</option>
                      <option value="consumed">Consumed</option>
                      <option value="availableBalance">Available</option>
                      <option value="utilizationPct">Utilization %</option>
                    </Select>
                    <Select
                      className="h-8 w-24 text-xs"
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
                    >
                      <option value="asc">Asc</option>
                      <option value="desc">Desc</option>
                    </Select>
                  </div>
                </div>

                {utilizationQuery.data.data.items.length === 0 ? (
                  <EmptyState title="No balance records found" description="Try adjusting the year or filter criteria." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3 text-left">Employee</th>
                          <th className="px-3 py-3 text-left">Dept</th>
                          <th className="px-3 py-3 text-left">Leave Type</th>
                          <th className="px-3 py-3 text-right">Entitled</th>
                          <th className="px-3 py-3 text-right">Reserved</th>
                          <th className="px-3 py-3 text-right">Consumed</th>
                          <th className="px-3 py-3 text-right">Available</th>
                          <th className="px-4 py-3 text-right">Util %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {utilizationQuery.data.data.items.map((row) => (
                          <tr key={row.accountId} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-slate-900">{row.employee.legalName}</div>
                              <div className="font-mono text-xs text-slate-500">{row.employee.employeeId}</div>
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">{row.employee.department.code}</td>
                            <td className="px-3 py-2.5">
                              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: row.leaveType.displayColor }} />
                              {row.leaveType.name}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">{row.entitled.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-amber-700">{row.pendingReserved.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-indigo-700">{row.consumed.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">{row.availableBalance.toFixed(2)}</td>
                            <td className="px-4 py-2.5 text-right font-mono">{row.utilizationPct.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {utilizationQuery.data.meta && utilizationQuery.data.meta.totalPages > 1 && (
                  <PaginationBar
                    page={utilizationQuery.data.meta.page}
                    totalPages={utilizationQuery.data.meta.totalPages}
                    total={utilizationQuery.data.meta.total}
                    onPage={setPage}
                  />
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB: TEAM & OVERLAPS */}
      {tab === 'team' && isManagerOrAbove && (
        <>
          <Card className="p-4 flex flex-wrap items-end gap-3">
            <div>
              <Label>Overlap Window Start</Label>
              <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div>
              <Label>Overlap Window End</Label>
              <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            {(fromDate || toDate) && (
              <Button variant="ghost" size="sm" onClick={() => { setFromDate(''); setToDate(''); }}>
                Reset Window
              </Button>
            )}
          </Card>

          {teamQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : teamQuery.isError || !teamQuery.data ? (
            <ErrorState message="Unable to load team utilization" onRetry={() => void teamQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Team Size" value={String(teamQuery.data.summary.teamCount)} sub={`${teamQuery.data.window.fromDate} → ${teamQuery.data.window.toDate}`} />
                <KpiCard label="Team Utilization" value={`${teamQuery.data.summary.teamUtilizationPct.toFixed(1)}%`} sub={`${teamQuery.data.summary.totalConsumed.toFixed(1)} / ${teamQuery.data.summary.totalEntitled.toFixed(1)} d`} />
                <KpiCard label="Overlapping Days" value={String(teamQuery.data.summary.overlappingDaysCount)} sub="Dates with 2+ members off" />
                <KpiCard label="Window Absences" value={String(teamQuery.data.summary.upcomingAbsencesCount)} sub="Approved & pending in window" />
              </div>

              {teamQuery.data.overlaps.length > 0 && (
                <Card className="p-5 border-amber-200 bg-amber-50/40">
                  <div className="mb-3 flex items-center gap-2 text-amber-900">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-semibold">Overlapping Team Absences Detected</h3>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {teamQuery.data.overlaps.slice(0, 12).map((ov) => (
                      <div key={ov.date} className="rounded-lg border border-amber-200 bg-white p-3 text-xs">
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span className="font-mono">{ov.date}</span>
                          <Badge tone="amber">{ov.overlapCount} off</Badge>
                        </div>
                        <ul className="mt-1.5 space-y-0.5 text-slate-600">
                          {ov.employees.map((e) => (
                            <li key={e.employeeId}>
                              {e.employeeName} ({e.leaveTypeCode})
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <Card className="overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-slate-900">Team Member Utilization</h3>
                </div>
                {teamQuery.data.members.length === 0 ? (
                  <EmptyState title="No team members" description="No employees fall within your team scope." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3 text-left">Employee</th>
                          <th className="px-3 py-3 text-left">Department</th>
                          <th className="px-3 py-3 text-right">Entitled</th>
                          <th className="px-3 py-3 text-right">Consumed</th>
                          <th className="px-3 py-3 text-right">Reserved</th>
                          <th className="px-3 py-3 text-right">Available</th>
                          <th className="px-4 py-3 text-right">Util %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {teamQuery.data.members.map((m) => (
                          <tr key={m.employeeId} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-slate-900">{m.legalName}</div>
                              <div className="font-mono text-xs text-slate-500">{m.employeeCode}</div>
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">{m.department.name}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{m.entitled.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-indigo-700">{m.consumed.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono text-amber-700">{m.pendingReserved.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">{m.availableBalance.toFixed(2)}</td>
                            <td className="px-4 py-2.5 text-right font-mono">{m.utilizationPct.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB: DEPARTMENT SUMMARY */}
      {tab === 'departments' && isOrgOrDept && (
        <>
          {deptSummaryQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : deptSummaryQuery.isError || !deptSummaryQuery.data ? (
            <ErrorState message="Unable to load department summary" onRetry={() => void deptSummaryQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              <Card className="p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-900">
                  Department Utilization Comparison ({deptSummaryQuery.data.leaveYear})
                </h3>
                <p className="mb-4 text-xs text-slate-500">
                  Consumed vs Available balance across active departments.
                </p>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={deptSummaryQuery.data.departments}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="departmentCode" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="consumed" name="Consumed" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="pendingReserved" name="Reserved" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="availableBalance" name="Available" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-4 py-3 text-left">Department</th>
                        <th className="px-3 py-3 text-right">Headcount</th>
                        <th className="px-3 py-3 text-right">Entitled</th>
                        <th className="px-3 py-3 text-right">Consumed</th>
                        <th className="px-3 py-3 text-right">Available</th>
                        <th className="px-3 py-3 text-right">Paid</th>
                        <th className="px-3 py-3 text-right">Unpaid</th>
                        <th className="px-3 py-3 text-right">WFH</th>
                        <th className="px-4 py-3 text-right">Util %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {deptSummaryQuery.data.departments.map((d) => (
                        <tr key={d.departmentId} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {d.departmentName} <span className="font-mono text-xs text-slate-500">({d.departmentCode})</span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono">{d.headcount}</td>
                          <td className="px-3 py-3 text-right font-mono">{d.entitled.toFixed(2)}</td>
                          <td className="px-3 py-3 text-right font-mono text-indigo-700">{d.consumed.toFixed(2)}</td>
                          <td className="px-3 py-3 text-right font-mono text-emerald-700">{d.availableBalance.toFixed(2)}</td>
                          <td className="px-3 py-3 text-right font-mono">{d.paidDays.toFixed(2)}</td>
                          <td className="px-3 py-3 text-right font-mono">{d.unpaidDays.toFixed(2)}</td>
                          <td className="px-3 py-3 text-right font-mono">{d.wfhDays.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold">{d.utilizationPct.toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB: PENDING APPROVALS & SLA */}
      {tab === 'pending' && isManagerOrAbove && (
        <>
          {pendingQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : pendingQuery.isError || !pendingQuery.data ? (
            <ErrorState message="Unable to load pending approvals report" onRetry={() => void pendingQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Pending Requests" value={String(pendingQuery.data.data.summary.totalPendingCount)} sub={`${pendingQuery.data.data.summary.totalPendingDays.toFixed(1)} total days`} />
                <KpiCard label="Overdue SLA" value={String(pendingQuery.data.data.summary.overdueCount)} sub="Past assignment due date" />
                <KpiCard label="On Time" value={String(pendingQuery.data.data.summary.onTimeCount)} sub="Within SLA window" />
                <KpiCard label="Avg Queue Age" value={`${pendingQuery.data.data.summary.avgAgeHours} hrs`} sub="Since submission" />
              </div>

              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
                  <h3 className="text-sm font-semibold text-slate-900">Pending Approvals Bottleneck Queue</h3>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overdueOnly}
                      onChange={(e) => {
                        setOverdueOnly(e.target.checked);
                        setPage(1);
                      }}
                    />
                    Overdue SLA only
                  </label>
                </div>
                {pendingQuery.data.data.items.length === 0 ? (
                  <EmptyState title="No pending approvals" description="All scoped leave requests have been reviewed." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3 text-left">Ref #</th>
                          <th className="px-3 py-3 text-left">Employee</th>
                          <th className="px-3 py-3 text-left">Type</th>
                          <th className="px-3 py-3 text-left">Dates</th>
                          <th className="px-3 py-3 text-right">Days</th>
                          <th className="px-3 py-3 text-left">Pending Approver</th>
                          <th className="px-4 py-3 text-right">Age / SLA</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pendingQuery.data.data.items.map((item) => (
                          <tr key={item.leaveApplicationId} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-mono text-xs text-slate-700">{item.referenceNumber}</td>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-slate-900">{item.employee.legalName}</div>
                              <div className="text-xs text-slate-500">{item.employee.department.name}</div>
                            </td>
                            <td className="px-3 py-2.5">{item.leaveType.code}</td>
                            <td className="px-3 py-2.5 font-mono text-xs">{item.startDate} → {item.endDate}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{item.deductibleUnits.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-xs text-slate-700">
                              {item.pendingApprovers.map((a) => a.approverName).join(', ') || '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <Badge tone={item.isOverdue ? 'rose' : 'amber'}>
                                {item.ageHours}h {item.isOverdue ? '• Overdue' : ''}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB: ENCASHMENT & CARRY-FORWARD */}
      {tab === 'encashment' && isOrgOrDept && (
        <>
          {encashmentQuery.isLoading ? (
            <Card><LoadingSkeleton rows={6} /></Card>
          ) : encashmentQuery.isError || !encashmentQuery.data ? (
            <ErrorState message="Unable to load encashment report" onRetry={() => void encashmentQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard label="Total Entitled" value={encashmentQuery.data.data.summary.totalEntitled.toFixed(2)} sub="Year entitlement" />
                <KpiCard label="Carry Forward" value={encashmentQuery.data.data.summary.totalCarryForward.toFixed(2)} sub="Carried into year" />
                <KpiCard label="Expired" value={encashmentQuery.data.data.summary.totalExpired.toFixed(2)} sub="Lapsed carry-forward" />
                <KpiCard label="Encashed (Ledger)" value={encashmentQuery.data.data.summary.totalEncashedLedger.toFixed(2)} sub={`Approved: ${encashmentQuery.data.data.summary.approvedDays.toFixed(2)} d`} />
                <KpiCard label="Pending Encashment" value={encashmentQuery.data.data.summary.pendingRequestedDays.toFixed(2)} sub={`${encashmentQuery.data.data.summary.pendingRequestsCount} requests`} />
              </div>

              <Card className="p-5">
                <h3 className="mb-4 text-sm font-semibold text-slate-900">
                  Entitlement, Carry-Forward, Expiry & Encashment by Leave Type
                </h3>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={encashmentQuery.data.data.byLeaveType}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="carryForward" name="Carry Forward" fill="#6366f1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="expired" name="Expired" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="encashed" name="Encashed" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3">
                  <h3 className="text-sm font-semibold text-slate-900">Encashment Requests</h3>
                </div>
                {encashmentQuery.data.data.items.length === 0 ? (
                  <EmptyState title="No encashment requests" description="No encashment requests exist for the selected filters." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-3 text-left">Employee</th>
                          <th className="px-3 py-3 text-left">Type</th>
                          <th className="px-3 py-3 text-right">Requested</th>
                          <th className="px-3 py-3 text-right">Approved</th>
                          <th className="px-3 py-3 text-left">Status</th>
                          <th className="px-4 py-3 text-left">Payroll Batch</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {encashmentQuery.data.data.items.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5">
                              <div className="font-medium text-slate-900">{r.employee.legalName}</div>
                              <div className="font-mono text-xs text-slate-500">{r.employee.employeeId}</div>
                            </td>
                            <td className="px-3 py-2.5">{r.leaveType.name}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{r.daysRequested.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-right font-mono">{r.daysApproved !== null ? r.daysApproved.toFixed(2) : '—'}</td>
                            <td className="px-3 py-2.5">
                              <Badge tone={r.status === 'APPROVED' || r.status === 'EXPORTED' ? 'emerald' : r.status === 'PENDING' ? 'amber' : 'rose'}>
                                {r.status}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{r.payrollBatchRef ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </>
      )}

      {/* TAB: EXPORT JOBS */}
      {tab === 'exports' && (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Generated Report Exports</h3>
          </div>
          {exportsListQuery.isLoading ? (
            <LoadingSkeleton rows={5} />
          ) : exportsListQuery.isError ? (
            <ErrorState message="Unable to load export jobs" onRetry={() => void exportsListQuery.refetch()} />
          ) : !exportsListQuery.data?.data.length ? (
            <EmptyState
              title="No exports generated yet"
              description="Click Export CSV or Export PDF above to generate a report."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Report Type</th>
                    <th className="px-3 py-3 text-left">Format</th>
                    <th className="px-3 py-3 text-left">Scope</th>
                    <th className="px-3 py-3 text-left">Status</th>
                    <th className="px-3 py-3 text-right">Rows</th>
                    <th className="px-3 py-3 text-left">Created</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {exportsListQuery.data.data.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{job.reportType}</td>
                      <td className="px-3 py-2.5"><Badge tone="indigo">{job.format}</Badge></td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{job.scope}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone={job.status === 'COMPLETED' ? 'emerald' : job.status === 'FAILED' ? 'rose' : 'amber'}>
                          {job.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">{job.rowCount ?? 0}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-500">
                        {new Date(job.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {job.status === 'COMPLETED' && job.fileName ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              void apiDownloadFile(
                                `/reports/exports/${job.id}/download`,
                                job.fileName ?? `report.${job.format.toLowerCase()}`,
                              )
                            }
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">{job.errorMessage ?? 'Processing'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  badge,
}: {
  label: string;
  value: string;
  sub: string;
  badge?: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-slate-500">{label}</div>
        {badge ? <Badge tone="emerald">{badge}</Badge> : null}
      </div>
      <div className="mt-1 text-2xl font-bold text-slate-900 font-mono">{value}</div>
      <div className="mt-0.5 text-xs text-slate-500">{sub}</div>
    </Card>
  );
}

function PaginationBar({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (next: number) => void;
}) {
  return (
    <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
      <span>
        Page {page} of {totalPages} ({total} total)
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
