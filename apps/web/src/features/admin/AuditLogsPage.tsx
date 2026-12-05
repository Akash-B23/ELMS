import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../lib/api-client';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingSkeleton } from '../../components/ui/primitives';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string | null;
  createdAt: string;
  actor: {
    officialEmail: string;
    employeeProfile: { legalName: string; employeeId: string } | null;
  } | null;
}

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const auditQuery = useQuery({
    queryKey: ['audit-logs', { page, search }],
    queryFn: async () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '20',
        ...(search ? { search } : {}),
      });
      return apiFetch<AuditRow[]>(`/audit-logs?${qs.toString()}`);
    },
  });

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <Input
          className="max-w-sm"
          placeholder="Filter by action, entity type, or ID..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </Card>

      <Card className="overflow-hidden">
        {auditQuery.isLoading ? (
          <LoadingSkeleton rows={6} />
        ) : auditQuery.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load audit logs" onRetry={() => void auditQuery.refetch()} />
          </div>
        ) : !auditQuery.data?.data.length ? (
          <EmptyState title="No audit events" description="Recorded actions will appear here." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {auditQuery.data.data.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {new Date(row.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-slate-800">
                        {row.actor?.employeeProfile?.legalName ?? row.actor?.officialEmail ?? 'System'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="indigo">{row.action}</Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">
                        {row.entityType}:{row.entityId.slice(0, 8)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{row.ipAddress ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {auditQuery.data.meta && (
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {auditQuery.data.meta.page} of {auditQuery.data.meta.totalPages}
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= auditQuery.data.meta.totalPages}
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
    </div>
  );
}
