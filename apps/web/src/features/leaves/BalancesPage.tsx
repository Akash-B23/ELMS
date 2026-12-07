import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, PlayCircle, Wallet } from 'lucide-react';
import { LEDGER_TX_TYPES, PERMISSIONS } from '@elms/shared';
import { useAuth } from '../auth/AuthContext';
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
  Textarea,
} from '../../components/ui/primitives';

interface BalanceAccountItem {
  leaveTypeId: string;
  leaveYear: number;
  openingBalance: number;
  accrued: number;
  carryForward: number;
  adjusted: number;
  pendingReserved: number;
  consumed: number;
  expired: number;
  encashed: number;
  availableBalance: number;
  leaveType: {
    id: string;
    code: string;
    name: string;
    displayColor: string;
    category: string;
    isPaid: boolean;
  };
  policyRule?: {
    encashmentEnabled?: boolean;
    encashmentMinRetain?: number;
    encashmentMaxDays?: number;
  } | null;
}

interface BalancesResponse {
  leaveYear: number;
  policyName: string | null;
  balances: BalanceAccountItem[];
}

interface LedgerRow {
  id: string;
  txType: string;
  amount: number;
  balanceAfter: number;
  periodKey: string | null;
  reason: string;
  createdAt: string;
  leaveType: { id: string; code: string; name: string; displayColor: string };
  employee: { id: string; employeeId: string; legalName: string };
  leaveApplication: { id: string; referenceNumber: string; status: string } | null;
}

export function BalancesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [year, setYear] = useState('2026');
  const [txTypeFilter, setTxTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [accrualResult, setAccrualResult] = useState<string | null>(null);
  const [encashTarget, setEncashTarget] = useState<BalanceAccountItem | null>(null);
  const [encashDays, setEncashDays] = useState('1');
  const [encashReason, setEncashReason] = useState('');
  const [encashError, setEncashError] = useState<string | null>(null);

  const encashMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/balances/encashments', {
        method: 'POST',
        body: JSON.stringify({
          leaveTypeId: encashTarget!.leaveTypeId,
          leaveYear: Number(year),
          daysRequested: Number(encashDays),
          reason: encashReason,
        }),
      }),
    onSuccess: async () => {
      setEncashTarget(null);
      setEncashReason('');
      setEncashError(null);
      setAccrualResult('Encashment request submitted for HR/Finance approval.');
      await queryClient.invalidateQueries({ queryKey: ['my-balances'] });
    },
    onError: (err) => {
      setEncashError(err instanceof ApiClientError ? err.message : 'Failed to request encashment');
    },
  });

  const balancesQuery = useQuery({
    queryKey: ['my-balances', year],
    queryFn: async () => (await apiFetch<BalancesResponse>(`/balances/me?year=${year}`)).data,
  });

  const ledgerQuery = useQuery({
    queryKey: ['balance-ledger', year, txTypeFilter, page],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        leaveYear: year,
        sortOrder: 'desc',
        ...(txTypeFilter ? { txType: txTypeFilter } : {}),
      });
      return apiFetch<LedgerRow[]>(`/balances/ledger?${params.toString()}`);
    },
  });

  const accrualMutation = useMutation({
    mutationFn: async () =>
      apiFetch<{
        processedEmployees: number;
        creditedCount: number;
        skippedCount: number;
        totalCreditedDays: number;
      }>('/balances/jobs/accrual', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: async (res) => {
      setAccrualResult(
        `Processed ${res.data.processedEmployees} employees: credited ${res.data.creditedCount} entries (${res.data.totalCreditedDays.toFixed(2)} days), skipped ${res.data.skippedCount} already accrued.`,
      );
      await queryClient.invalidateQueries({ queryKey: ['my-balances'] });
      await queryClient.invalidateQueries({ queryKey: ['balance-ledger'] });
    },
    onError: (err) => {
      setAccrualResult(err instanceof ApiClientError ? err.message : 'Accrual job failed');
    },
  });

  const ledgerItems = ledgerQuery.data?.data ?? [];
  const meta = ledgerQuery.data?.meta;

  return (
    <div className="space-y-6">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Wallet className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Leave Balances & Append-Only Ledger</h2>
            <p className="text-xs text-slate-500">
              Policy: {balancesQuery.data?.policyName ?? 'Standard'} · Leave Year {year}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            className="w-28"
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setPage(1);
            }}
          >
            <option value="2025">2025</option>
            <option value="2026">2026</option>
            <option value="2027">2027</option>
          </Select>

          {hasPermission(PERMISSIONS.POLICY_MANAGE) && (
            <Button
              variant="outline"
              size="sm"
              disabled={accrualMutation.isPending}
              onClick={() => accrualMutation.mutate()}
            >
              <PlayCircle className="h-4 w-4" />
              {accrualMutation.isPending ? 'Running Accrual...' : 'Run Accrual Job'}
            </Button>
          )}
        </div>
      </Card>

      {accrualResult && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
          {accrualResult}
        </div>
      )}

      {/* Balance Cards */}
      {balancesQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : balancesQuery.isError ? (
        <ErrorState message="Failed to load leave balances" onRetry={() => void balancesQuery.refetch()} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(balancesQuery.data?.balances ?? []).map((b) => (
            <Card key={b.leaveTypeId} className="p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: b.leaveType.displayColor }}
                  />
                  <span className="text-sm font-semibold text-slate-900">{b.leaveType.name}</span>
                </div>
                <Badge tone={b.leaveType.isPaid ? 'indigo' : 'slate'}>{b.leaveType.code}</Badge>
              </div>
              <div className="mt-4 flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Available</span>
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {b.availableBalance.toFixed(2)} <span className="text-xs font-normal text-slate-500">d</span>
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-600">
                <div>
                  <div className="text-slate-400">Opening/Accr</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {(b.openingBalance + b.accrued + b.carryForward).toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Reserved</div>
                  <div className="font-mono font-semibold text-amber-700">{b.pendingReserved.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Consumed</div>
                  <div className="font-mono font-semibold text-slate-800">{b.consumed.toFixed(2)}</div>
                </div>
              </div>
              {b.policyRule?.encashmentEnabled && b.availableBalance > (b.policyRule.encashmentMinRetain ?? 0) && (
                <div className="mt-3 pt-2 border-t border-slate-100">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      setEncashTarget(b);
                      setEncashDays('1');
                      setEncashReason('');
                      setEncashError(null);
                    }}
                  >
                    <Banknote className="h-3.5 w-3.5" />
                    Request Encashment
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* Ledger Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">Ledger Transactions</h3>
          <Select
            className="w-44"
            value={txTypeFilter}
            onChange={(e) => {
              setTxTypeFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Transaction Types</option>
            {LEDGER_TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>

        {ledgerQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : ledgerQuery.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load balance ledger" onRetry={() => void ledgerQuery.refetch()} />
          </div>
        ) : ledgerItems.length === 0 ? (
          <EmptyState
            title="No ledger transactions"
            description="Opening grants, accruals, reservations, and leave deductions will appear here."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Timestamp</th>
                    <th className="px-4 py-3 font-medium">Employee</th>
                    <th className="px-4 py-3 font-medium">Leave Type</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium text-right">Amount</th>
                    <th className="px-4 py-3 font-medium text-right">Balance After</th>
                    <th className="px-4 py-3 font-medium">Reason / Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {ledgerItems.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-slate-500">
                        {new Date(tx.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-slate-800">{tx.employee.legalName}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">{tx.leaveType.code}</td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            tx.txType === 'RESERVE' || tx.txType === 'CONSUME'
                              ? 'amber'
                              : tx.txType === 'OPENING' || tx.txType === 'ACCRUAL' || tx.txType === 'RELEASE'
                                ? 'emerald'
                                : 'slate'
                          }
                        >
                          {tx.txType}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                        {tx.amount.toFixed(3)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700">
                        {tx.balanceAfter.toFixed(3)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {tx.reason}
                        {tx.leaveApplication && (
                          <span className="ml-1.5 font-mono text-[11px] text-indigo-600">
                            ({tx.leaveApplication.referenceNumber})
                          </span>
                        )}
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
        open={Boolean(encashTarget)}
        title={`Request Leave Encashment — ${encashTarget?.leaveType.name ?? ''}`}
        onClose={() => setEncashTarget(null)}
      >
        {encashTarget && (
          <div className="space-y-4">
            {encashError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {encashError}
              </div>
            )}
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 space-y-1">
              <div>Available Balance: <strong>{encashTarget.availableBalance.toFixed(2)}d</strong></div>
              <div>Min Balance to Retain: <strong>{(encashTarget.policyRule?.encashmentMinRetain ?? 0).toFixed(2)}d</strong></div>
              <div>Max Encashment Days: <strong>{(encashTarget.policyRule?.encashmentMaxDays ?? 0).toFixed(2)}d</strong></div>
            </div>
            <div>
              <Label>Days to Encash</Label>
              <Input
                type="number"
                step="0.5"
                min="0.5"
                value={encashDays}
                onChange={(e) => setEncashDays(e.target.value)}
              />
            </div>
            <div>
              <Label>Reason</Label>
              <Textarea
                rows={3}
                value={encashReason}
                onChange={(e) => setEncashReason(e.target.value)}
                placeholder="Year-end or eligible leave encashment request"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEncashTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={encashMutation.isPending || encashReason.trim().length < 3}
                onClick={() => encashMutation.mutate()}
              >
                {encashMutation.isPending ? 'Submitting...' : 'Submit Encashment Request'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
