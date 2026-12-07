import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  CalendarClock,
  Check,
  Download,
  PlayCircle,
  Scale,
  X,
} from 'lucide-react';
import { LEAVE_ADJUSTMENT_TYPES, PERMISSIONS } from '@elms/shared';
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
  Modal,
  Select,
  Textarea,
} from '../../components/ui/primitives';

interface EmployeeOpt {
  id: string;
  employeeId: string;
  legalName: string;
}

interface LeaveTypeOpt {
  id: string;
  code: string;
  name: string;
  displayColor: string;
}

interface AdjustmentRow {
  id: string;
  leaveYear: number;
  adjustmentType: string;
  amount: number;
  reason: string;
  createdAt: string;
  employee: { id: string; employeeId: string; legalName: string };
  leaveType: { id: string; code: string; name: string; displayColor: string };
  ledgerTx: { id: string; txType: string; balanceAfter: number };
  actor: { id: string; officialEmail: string } | null;
}

interface EncashmentRow {
  id: string;
  leaveYear: number;
  daysRequested: number;
  daysApproved: number | null;
  status: string;
  reason: string;
  reviewComment: string | null;
  payrollBatchRef: string | null;
  createdAt: string;
  employee: { id: string; employeeId: string; legalName: string; department?: { name: string } };
  leaveType: { id: string; code: string; name: string; displayColor: string };
}

interface CarryForwardPreview {
  jobId: string | null;
  mode: string;
  fromLeaveYear: number;
  toLeaveYear: number;
  processedAccounts: number;
  carriedCount: number;
  expiredCount: number;
  totalCarriedDays: number;
  totalExpiredDays: number;
  items: Array<{
    employeeId: string;
    employeeCode: string;
    legalName: string;
    leaveTypeId: string;
    leaveTypeCode: string;
    leaveTypeName: string;
    availableBefore: number;
    carryForwardAmount: number;
    expiredAmount: number;
    expiryDate: string | null;
    alreadyProcessed: boolean;
  }>;
}

export function AdminBalancesPage() {
  const { hasPermission } = useAuth();
  const canAdjust = hasPermission(PERMISSIONS.BALANCE_ADJUST);
  const canEncash = hasPermission(PERMISSIONS.BALANCE_ENCASH_APPROVE);
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'adjustments' | 'encashments' | 'jobs'>(
    canAdjust ? 'adjustments' : 'encashments',
  );
  const [banner, setBanner] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);

  // Adjustment Form State
  const [adjPage, setAdjPage] = useState(1);
  const [adjModalOpen, setAdjModalOpen] = useState(false);
  const [adjEmployeeId, setAdjEmployeeId] = useState('');
  const [adjLeaveTypeId, setAdjLeaveTypeId] = useState('');
  const [adjYear, setAdjYear] = useState('2026');
  const [adjType, setAdjType] = useState<'CREDIT' | 'DEBIT' | 'REVERSAL'>('CREDIT');
  const [adjAmount, setAdjAmount] = useState('1');
  const [adjReversedTxId, setAdjReversedTxId] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Encashment State
  const [encPage, setEncPage] = useState(1);
  const [encStatus, setEncStatus] = useState('PENDING');
  const [reviewTarget, setReviewTarget] = useState<{
    row: EncashmentRow;
    action: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [reviewDays, setReviewDays] = useState('');
  const [reviewComment, setReviewComment] = useState('');

  // Jobs State
  const [accrualAsOf, setAccrualAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [fromYear, setFromYear] = useState('2026');
  const [cfPreview, setCfPreview] = useState<CarryForwardPreview | null>(null);
  const [expiryYear, setExpiryYear] = useState('2027');
  const [expiryAsOf, setExpiryAsOf] = useState('2027-04-05');
  const [expiryPreview, setExpiryPreview] = useState<{
    expiredCount: number;
    totalExpiredDays: number;
    items: Array<{
      employeeCode: string;
      legalName: string;
      leaveTypeCode: string;
      expiryDate: string;
      amountToExpire: number;
    }>;
  } | null>(null);

  const employeesQuery = useQuery({
    queryKey: ['employees', 'selector'],
    queryFn: async () => (await apiFetch<EmployeeOpt[]>('/employees?limit=100')).data,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['leave-types', 'selector'],
    queryFn: async () => (await apiFetch<LeaveTypeOpt[]>('/leave-types')).data,
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['balance-adjustments', adjPage],
    enabled: activeTab === 'adjustments',
    queryFn: async () => apiFetch<AdjustmentRow[]>(`/balances/adjustments?page=${adjPage}&limit=15&sortOrder=desc`),
  });

  const employeeLedgerQuery = useQuery({
    queryKey: ['balance-ledger-for-rev', adjEmployeeId, adjLeaveTypeId, adjYear],
    enabled: adjModalOpen && adjType === 'REVERSAL' && Boolean(adjEmployeeId),
    queryFn: async () => {
      const qs = new URLSearchParams({
        employeeId: adjEmployeeId,
        leaveYear: adjYear,
        limit: '30',
        sortOrder: 'desc',
        ...(adjLeaveTypeId ? { leaveTypeId: adjLeaveTypeId } : {}),
      });
      return (
        await apiFetch<
          Array<{
            id: string;
            txType: string;
            amount: number;
            reason: string;
            createdAt: string;
            leaveTypeId: string;
          }>
        >(`/balances/ledger?${qs.toString()}`)
      ).data;
    },
  });

  const encashmentsQuery = useQuery({
    queryKey: ['encashments', encPage, encStatus],
    enabled: activeTab === 'encashments',
    queryFn: async () => {
      const qs = new URLSearchParams({
        page: String(encPage),
        limit: '15',
        sortOrder: 'desc',
        ...(encStatus ? { status: encStatus } : {}),
      });
      return apiFetch<EncashmentRow[]>(`/balances/encashments?${qs.toString()}`);
    },
  });

  const createAdjMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/balances/adjustments', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          employeeId: adjEmployeeId,
          leaveTypeId: adjLeaveTypeId,
          leaveYear: Number(adjYear),
          adjustmentType: adjType,
          ...(adjType === 'REVERSAL'
            ? { reversedTransactionId: adjReversedTxId }
            : { amount: Number(adjAmount) }),
          reason: adjReason,
        }),
      }),
    onSuccess: async () => {
      setAdjModalOpen(false);
      setAdjReason('');
      setAdjReversedTxId('');
      setBanner({ tone: 'emerald', text: 'Balance adjustment posted to append-only ledger.' });
      await queryClient.invalidateQueries({ queryKey: ['balance-adjustments'] });
      await queryClient.invalidateQueries({ queryKey: ['balance-ledger'] });
    },
    onError: (err) => {
      setBanner({
        tone: 'rose',
        text: err instanceof ApiClientError ? err.message : 'Failed to post balance adjustment',
      });
    },
  });

  const encashReviewMutation = useMutation({
    mutationFn: async () => {
      if (!reviewTarget) return;
      if (reviewTarget.action === 'APPROVE') {
        return apiFetch(`/balances/encashments/${reviewTarget.row.id}/approve`, {
          method: 'POST',
          headers: { 'Idempotency-Key': crypto.randomUUID() },
          body: JSON.stringify({
            daysApproved: reviewDays ? Number(reviewDays) : undefined,
            comment: reviewComment || undefined,
          }),
        });
      }
      return apiFetch(`/balances/encashments/${reviewTarget.row.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ comment: reviewComment }),
      });
    },
    onSuccess: async () => {
      setReviewTarget(null);
      setReviewComment('');
      setBanner({ tone: 'emerald', text: 'Encashment decision saved.' });
      await queryClient.invalidateQueries({ queryKey: ['encashments'] });
    },
    onError: (err) => {
      setBanner({
        tone: 'rose',
        text: err instanceof ApiClientError ? err.message : 'Failed to process encashment',
      });
    },
  });

  const accrualMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{ processedEmployees: number; creditedCount: number; totalCreditedDays: number }>(
        '/balances/jobs/accrual',
        { method: 'POST', body: JSON.stringify({ asOfDate: accrualAsOf }) },
      ),
    onSuccess: (res) => {
      setBanner({
        tone: 'emerald',
        text: `Accrual completed: ${res.data.creditedCount} entries (${res.data.totalCreditedDays.toFixed(2)} days) across ${res.data.processedEmployees} employees.`,
      });
    },
    onError: (err) => {
      setBanner({ tone: 'rose', text: err instanceof ApiClientError ? err.message : 'Accrual job failed' });
    },
  });

  const yearEndMutation = useMutation({
    mutationFn: async (mode: 'PREVIEW' | 'EXECUTE') =>
      apiFetch<CarryForwardPreview>('/balances/jobs/year-end', {
        method: 'POST',
        body: JSON.stringify({ fromLeaveYear: Number(fromYear), mode }),
      }),
    onSuccess: (res) => {
      setCfPreview(res.data);
      if (res.data.mode === 'EXECUTE') {
        setBanner({
          tone: 'emerald',
          text: `Year-end carry-forward executed: ${res.data.carriedCount} carried (${res.data.totalCarriedDays.toFixed(2)}d), ${res.data.expiredCount} expired (${res.data.totalExpiredDays.toFixed(2)}d).`,
        });
      }
    },
    onError: (err) => {
      setBanner({ tone: 'rose', text: err instanceof ApiClientError ? err.message : 'Year-end job failed' });
    },
  });

  const expiryMutation = useMutation({
    mutationFn: async (mode: 'PREVIEW' | 'EXECUTE') =>
      apiFetch<{
        expiredCount: number;
        totalExpiredDays: number;
        items: Array<{
          employeeCode: string;
          legalName: string;
          leaveTypeCode: string;
          expiryDate: string;
          amountToExpire: number;
        }>;
      }>('/balances/jobs/expiry', {
        method: 'POST',
        body: JSON.stringify({ leaveYear: Number(expiryYear), asOfDate: expiryAsOf, mode }),
      }),
    onSuccess: (res, mode) => {
      setExpiryPreview(res.data);
      if (mode === 'EXECUTE') {
        setBanner({
          tone: 'emerald',
          text: `Carry-forward expiry executed: ${res.data.expiredCount} entries (${res.data.totalExpiredDays.toFixed(2)}d expired).`,
        });
      }
    },
    onError: (err) => {
      setBanner({ tone: 'rose', text: err instanceof ApiClientError ? err.message : 'Expiry job failed' });
    },
  });

  return (
    <div className="space-y-6">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Scale className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">HR Balance Administration</h2>
            <p className="text-xs text-slate-500">
              Adjustments, ledger reversals, encashment approvals, payroll export, and carry-forward jobs.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canAdjust && (
            <Button
              size="sm"
              variant={activeTab === 'adjustments' ? 'primary' : 'outline'}
              onClick={() => setActiveTab('adjustments')}
            >
              Adjustments & Reversals
            </Button>
          )}
          {canEncash && (
            <Button
              size="sm"
              variant={activeTab === 'encashments' ? 'primary' : 'outline'}
              onClick={() => setActiveTab('encashments')}
            >
              Encashment & Payroll
            </Button>
          )}
          {canAdjust && (
            <Button
              size="sm"
              variant={activeTab === 'jobs' ? 'primary' : 'outline'}
              onClick={() => setActiveTab('jobs')}
            >
              Accrual, Carry-Forward & Expiry
            </Button>
          )}
        </div>
      </Card>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            banner.tone === 'emerald'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <Button variant="ghost" size="sm" onClick={() => setBanner(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* TAB 1: Adjustments & Reversals */}
      {activeTab === 'adjustments' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Balance Adjustments History</h3>
            <Button size="sm" onClick={() => setAdjModalOpen(true)}>
              <ArrowLeftRight className="h-4 w-4" />
              New Adjustment / Reversal
            </Button>
          </div>
          {adjustmentsQuery.isLoading ? (
            <LoadingSkeleton rows={5} />
          ) : adjustmentsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load balance adjustments"
                onRetry={() => void adjustmentsQuery.refetch()}
              />
            </div>
          ) : !adjustmentsQuery.data?.data.length ? (
            <EmptyState
              title="No HR balance adjustments yet"
              description="Post audited credits, debits, or ledger reversals with mandatory reasons."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Leave Type</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Balance After</th>
                      <th className="px-4 py-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {adjustmentsQuery.data.data.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-slate-500">
                          {new Date(row.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {row.employee.legalName}{' '}
                          <span className="font-mono text-slate-400">({row.employee.employeeId})</span>
                        </td>
                        <td className="px-4 py-3">{row.leaveType.code}</td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              row.adjustmentType === 'CREDIT'
                                ? 'emerald'
                                : row.adjustmentType === 'DEBIT'
                                  ? 'rose'
                                  : 'amber'
                            }
                          >
                            {row.adjustmentType}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold">
                          {row.amount > 0 ? `+${row.amount.toFixed(2)}` : row.amount.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-slate-700">
                          {row.ledgerTx.balanceAfter.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{row.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {adjustmentsQuery.data.meta && adjustmentsQuery.data.meta.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs">
                  <span>
                    Page {adjustmentsQuery.data.meta.page} of {adjustmentsQuery.data.meta.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={adjPage <= 1}
                      onClick={() => setAdjPage((p) => p - 1)}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={adjPage >= adjustmentsQuery.data.meta.totalPages}
                      onClick={() => setAdjPage((p) => p + 1)}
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

      {/* TAB 2: Encashments & Payroll Export */}
      {activeTab === 'encashments' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Encashment Requests</h3>
              <Select
                className="w-36"
                value={encStatus}
                onChange={(e) => {
                  setEncStatus(e.target.value);
                  setEncPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="PENDING">PENDING</option>
                <option value="APPROVED">APPROVED</option>
                <option value="EXPORTED">EXPORTED</option>
                <option value="REJECTED">REJECTED</option>
              </Select>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void apiDownloadFile(
                    '/balances/encashments/export?includeExported=true',
                    'encashment-payroll-preview.csv',
                  )
                }
              >
                <Download className="h-4 w-4" />
                Download CSV
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  await apiDownloadFile(
                    '/balances/encashments/export?markExported=true',
                    'encashment-payroll-batch.csv',
                  );
                  await queryClient.invalidateQueries({ queryKey: ['encashments'] });
                }}
              >
                <Download className="h-4 w-4" />
                Export & Mark Payroll Batch
              </Button>
            </div>
          </div>

          {encashmentsQuery.isLoading ? (
            <LoadingSkeleton rows={5} />
          ) : encashmentsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load encashment requests"
                onRetry={() => void encashmentsQuery.refetch()}
              />
            </div>
          ) : !encashmentsQuery.data?.data.length ? (
            <EmptyState
              title="No encashment requests"
              description="Approved leave encashment requests appear here for payroll export."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Leave Type</th>
                    <th className="px-4 py-3">Year</th>
                    <th className="px-4 py-3 text-right">Requested</th>
                    <th className="px-4 py-3 text-right">Approved</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Reason / Batch</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {encashmentsQuery.data.data.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.employee.legalName}{' '}
                        <span className="font-mono text-slate-400">({row.employee.employeeId})</span>
                      </td>
                      <td className="px-4 py-3">{row.leaveType.code}</td>
                      <td className="px-4 py-3 font-mono">{row.leaveYear}</td>
                      <td className="px-4 py-3 text-right font-mono">{row.daysRequested.toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {row.daysApproved !== null ? row.daysApproved.toFixed(2) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            row.status === 'APPROVED' || row.status === 'EXPORTED'
                              ? 'emerald'
                              : row.status === 'PENDING'
                                ? 'amber'
                                : 'rose'
                          }
                        >
                          {row.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.reason}
                        {row.payrollBatchRef && (
                          <div className="font-mono text-[11px] text-indigo-600">{row.payrollBatchRef}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.status === 'PENDING' && (
                          <div className="inline-flex gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReviewTarget({ row, action: 'APPROVE' });
                                setReviewDays(String(row.daysRequested));
                                setReviewComment('');
                              }}
                            >
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReviewTarget({ row, action: 'REJECT' });
                                setReviewComment('');
                              }}
                            >
                              <X className="h-3.5 w-3.5 text-rose-600" />
                              Reject
                            </Button>
                          </div>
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

      {/* TAB 3: Accrual, Carry-Forward & Expiry Jobs */}
      {activeTab === 'jobs' && (
        <div className="space-y-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <PlayCircle className="h-5 w-5 text-indigo-600" />
              <h3 className="text-sm font-semibold text-slate-900">1. Periodic Leave Accrual Job</h3>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label>As-Of Date</Label>
                <Input type="date" value={accrualAsOf} onChange={(e) => setAccrualAsOf(e.target.value)} />
              </div>
              <Button disabled={accrualMutation.isPending} onClick={() => accrualMutation.mutate()}>
                {accrualMutation.isPending ? 'Running...' : 'Run Idempotent Accrual'}
              </Button>
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-indigo-600" />
              <h3 className="text-sm font-semibold text-slate-900">2. Year-End Carry-Forward & Lapse</h3>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label>Closing Leave Year</Label>
                <Input
                  type="number"
                  className="w-32"
                  value={fromYear}
                  onChange={(e) => setFromYear(e.target.value)}
                />
              </div>
              <Button
                variant="outline"
                disabled={yearEndMutation.isPending}
                onClick={() => yearEndMutation.mutate('PREVIEW')}
              >
                Preview Carry-Forward
              </Button>
              <Button
                disabled={yearEndMutation.isPending}
                onClick={() => yearEndMutation.mutate('EXECUTE')}
              >
                Execute Carry-Forward
              </Button>
            </div>

            {cfPreview && (
              <div className="space-y-3 pt-2">
                <div className="grid gap-3 sm:grid-cols-3 text-xs">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-slate-500">Accounts Evaluated</div>
                    <div className="font-mono text-lg font-bold">{cfPreview.processedAccounts}</div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
                    <div>Total Carried to {cfPreview.toLeaveYear}</div>
                    <div className="font-mono text-lg font-bold">{cfPreview.totalCarriedDays.toFixed(2)}d</div>
                  </div>
                  <div className="rounded-lg bg-amber-50 p-3 text-amber-900">
                    <div>Total Lapsed / Expired</div>
                    <div className="font-mono text-lg font-bold">{cfPreview.totalExpiredDays.toFixed(2)}d</div>
                  </div>
                </div>
                {cfPreview.items.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Employee</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2 text-right">Available</th>
                          <th className="px-3 py-2 text-right">Carry Forward</th>
                          <th className="px-3 py-2 text-right">Expired</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {cfPreview.items.map((item) => (
                          <tr key={`${item.employeeId}-${item.leaveTypeId}`}>
                            <td className="px-3 py-2">
                              {item.legalName} ({item.employeeCode})
                            </td>
                            <td className="px-3 py-2">{item.leaveTypeCode}</td>
                            <td className="px-3 py-2 text-right font-mono">{item.availableBefore.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-700">
                              +{item.carryForwardAmount.toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-rose-700">
                              -{item.expiredAmount.toFixed(2)}
                            </td>
                            <td className="px-3 py-2">
                              <Badge tone={item.alreadyProcessed ? 'slate' : 'indigo'}>
                                {item.alreadyProcessed ? 'Processed' : 'Pending'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">3. Mid-Year Carry-Forward Expiry Check</h3>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <Label>Target Leave Year</Label>
                <Input
                  type="number"
                  className="w-32"
                  value={expiryYear}
                  onChange={(e) => setExpiryYear(e.target.value)}
                />
              </div>
              <div>
                <Label>As-Of Date</Label>
                <Input type="date" value={expiryAsOf} onChange={(e) => setExpiryAsOf(e.target.value)} />
              </div>
              <Button
                variant="outline"
                disabled={expiryMutation.isPending}
                onClick={() => expiryMutation.mutate('PREVIEW')}
              >
                Preview Expiry
              </Button>
              <Button
                disabled={expiryMutation.isPending}
                onClick={() => expiryMutation.mutate('EXECUTE')}
              >
                Execute Expiry
              </Button>
            </div>
            {expiryPreview && (
              <div className="text-xs text-slate-700">
                Found <strong>{expiryPreview.expiredCount}</strong> carry-forward balance(s) eligible for expiry (
                <strong>{expiryPreview.totalExpiredDays.toFixed(2)} days</strong>).
              </div>
            )}
          </Card>
        </div>
      )}

      {/* New Adjustment / Reversal Modal */}
      <Modal
        open={adjModalOpen}
        title="Post Balance Adjustment or Reversal"
        onClose={() => setAdjModalOpen(false)}
      >
        <div className="space-y-4">
          <div>
            <Label>Employee</Label>
            <Select value={adjEmployeeId} onChange={(e) => setAdjEmployeeId(e.target.value)}>
              <option value="">Select employee...</option>
              {employeesQuery.data?.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.legalName} ({e.employeeId})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Leave Type</Label>
              <Select value={adjLeaveTypeId} onChange={(e) => setAdjLeaveTypeId(e.target.value)}>
                <option value="">Select leave type...</option>
                {leaveTypesQuery.data?.map((lt) => (
                  <option key={lt.id} value={lt.id}>
                    {lt.name} ({lt.code})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Leave Year</Label>
              <Input type="number" value={adjYear} onChange={(e) => setAdjYear(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Adjustment Type</Label>
            <Select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as 'CREDIT' | 'DEBIT' | 'REVERSAL')}
            >
              {LEAVE_ADJUSTMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>
          {adjType === 'REVERSAL' ? (
            <div>
              <Label>Target Ledger Transaction to Reverse</Label>
              <Select value={adjReversedTxId} onChange={(e) => setAdjReversedTxId(e.target.value)}>
                <option value="">Select transaction...</option>
                {employeeLedgerQuery.data
                  ?.filter((tx) => tx.txType !== 'REVERSAL')
                  .map((tx) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.txType} ({tx.amount}) — {tx.reason.slice(0, 45)}
                    </option>
                  ))}
              </Select>
            </div>
          ) : (
            <div>
              <Label>Days Amount</Label>
              <Input
                type="number"
                step="0.25"
                min="0.25"
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
              />
            </div>
          )}
          <div>
            <Label>Mandatory Audit Reason</Label>
            <Textarea
              rows={3}
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Explain the policy or payroll basis for this adjustment..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAdjModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                createAdjMutation.isPending ||
                !adjEmployeeId ||
                !adjLeaveTypeId ||
                adjReason.trim().length < 5 ||
                (adjType === 'REVERSAL' && !adjReversedTxId)
              }
              onClick={() => createAdjMutation.mutate()}
            >
              {createAdjMutation.isPending ? 'Posting...' : 'Post Ledger Entry'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Encashment Review Modal */}
      <Modal
        open={Boolean(reviewTarget)}
        title={
          reviewTarget?.action === 'APPROVE' ? 'Approve Leave Encashment' : 'Reject Leave Encashment'
        }
        onClose={() => setReviewTarget(null)}
      >
        {reviewTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Employee: <strong>{reviewTarget.row.employee.legalName}</strong> ·{' '}
              {reviewTarget.row.leaveType.name} ({reviewTarget.row.daysRequested}d requested)
            </p>
            {reviewTarget.action === 'APPROVE' && (
              <div>
                <Label>Days to Approve</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={reviewDays}
                  onChange={(e) => setReviewDays(e.target.value)}
                />
              </div>
            )}
            <div>
              <Label>
                {reviewTarget.action === 'REJECT' ? 'Rejection Reason (Required)' : 'Comment (Optional)'}
              </Label>
              <Textarea
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReviewTarget(null)}>
                Cancel
              </Button>
              <Button
                variant={reviewTarget.action === 'REJECT' ? 'danger' : 'primary'}
                disabled={
                  encashReviewMutation.isPending ||
                  (reviewTarget.action === 'REJECT' && reviewComment.trim().length < 3)
                }
                onClick={() => encashReviewMutation.mutate()}
              >
                Confirm {reviewTarget.action}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
