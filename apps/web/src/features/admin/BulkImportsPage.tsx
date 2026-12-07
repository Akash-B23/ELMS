import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { IMPORT_TYPES } from '@elms/shared';
import { apiDownloadFile, apiFetch, apiUpload, ApiClientError } from '../../lib/api-client';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Label,
  LoadingSkeleton,
  Select,
} from '../../components/ui/primitives';

interface ImportJobRow {
  id: string;
  importType: string;
  fileName: string;
  status: string;
  totalRows: number;
  validRows: number;
  failedRows: number;
  duplicateRows: number;
  createdAt: string;
  confirmedAt: string | null;
}

interface PreviewResponse {
  job: ImportJobRow;
  previewRows: Array<Record<string, unknown>>;
  errors: Array<{
    rowNumber: number;
    field: string | null;
    errorMessage: string;
    rawRowJson: Record<string, string>;
  }>;
}

export function BulkImportsPage() {
  const queryClient = useQueryClient();
  const [importType, setImportType] = useState<(typeof IMPORT_TYPES)[number]>('EMPLOYEES');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [banner, setBanner] = useState<{ tone: 'emerald' | 'rose'; text: string } | null>(null);

  const jobsQuery = useQuery({
    queryKey: ['import-jobs'],
    queryFn: async () => apiFetch<ImportJobRow[]>('/imports?page=1&limit=20&sortOrder=desc'),
  });

  const previewMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Please select a CSV or Excel (.xlsx) file');
      const formData = new FormData();
      formData.append('importType', importType);
      formData.append('file', file);
      return (await apiUpload<PreviewResponse>('/imports/preview', formData)).data;
    },
    onSuccess: async (data) => {
      setPreview(data);
      setBanner({
        tone: data.job.failedRows > 0 ? 'rose' : 'emerald',
        text: `Validated ${data.job.totalRows} rows: ${data.job.validRows} valid, ${data.job.failedRows} failed (${data.job.duplicateRows} duplicates).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['import-jobs'] });
    },
    onError: (err) => {
      setBanner({
        tone: 'rose',
        text: err instanceof ApiClientError ? err.message : 'Import preview failed',
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: async (jobId: string) =>
      (
        await apiFetch<{ job: ImportJobRow; committedRows: number }>('/imports/confirm', {
          method: 'POST',
          body: JSON.stringify({ jobId }),
        })
      ).data,
    onSuccess: async (res) => {
      setBanner({
        tone: 'emerald',
        text: `Import confirmed: committed ${res.committedRows} valid rows (Job status: ${res.job.status}).`,
      });
      setPreview((prev) => (prev ? { ...prev, job: res.job } : null));
      await queryClient.invalidateQueries({ queryKey: ['import-jobs'] });
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      setBanner({
        tone: 'rose',
        text: err instanceof ApiClientError ? err.message : 'Failed to confirm import',
      });
    },
  });

  return (
    <div className="space-y-6">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Bulk CSV / Excel Import & Export</h2>
              <p className="text-xs text-slate-500">
                Upload CSV or XLSX spreadsheets, validate with duplicate detection, download row errors, and commit valid rows.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void apiDownloadFile('/imports/export/employees?format=csv', 'elms-employees.csv')}
            >
              <Download className="h-4 w-4" />
              Export Employees CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void apiDownloadFile('/imports/export/employees?format=xlsx', 'elms-employees.xlsx')}
            >
              <Download className="h-4 w-4" />
              Export Employees XLSX
            </Button>
          </div>
        </div>

        <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3 items-end">
          <div>
            <Label>Import Dataset Type</Label>
            <Select
              value={importType}
              onChange={(e) => setImportType(e.target.value as (typeof IMPORT_TYPES)[number])}
            >
              {IMPORT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Spreadsheet File (.csv or .xlsx)</Label>
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void apiDownloadFile(
                  `/imports/templates/${importType}`,
                  `elms-${importType.toLowerCase()}-template.csv`,
                )
              }
            >
              <Download className="h-4 w-4" />
              Template CSV
            </Button>
            <Button
              disabled={!file || previewMutation.isPending}
              onClick={() => previewMutation.mutate()}
            >
              <Upload className="h-4 w-4" />
              {previewMutation.isPending ? 'Validating...' : 'Upload & Preview'}
            </Button>
          </div>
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

      {preview && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Validation Preview — {preview.job.fileName}
              </h3>
              <p className="text-xs text-slate-500">
                Status: <Badge tone="indigo">{preview.job.status}</Badge>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {preview.job.failedRows > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void apiDownloadFile(
                      `/imports/${preview.job.id}/errors?format=csv`,
                      `import-errors-${preview.job.id}.csv`,
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  Download Error CSV
                </Button>
              )}
              {preview.job.status === 'PREVIEWED' && preview.job.validRows > 0 && (
                <Button
                  disabled={confirmMutation.isPending}
                  onClick={() => confirmMutation.mutate(preview.job.id)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {confirmMutation.isPending
                    ? 'Committing...'
                    : `Confirm & Import ${preview.job.validRows} Valid Row(s)`}
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-slate-500">Total Rows</div>
              <div className="font-mono text-lg font-bold">{preview.job.totalRows}</div>
            </div>
            <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900">
              <div>Valid Rows</div>
              <div className="font-mono text-lg font-bold">{preview.job.validRows}</div>
            </div>
            <div className="rounded-lg bg-rose-50 p-3 text-rose-900">
              <div>Failed Rows</div>
              <div className="font-mono text-lg font-bold">{preview.job.failedRows}</div>
            </div>
            <div className="rounded-lg bg-amber-50 p-3 text-amber-900">
              <div>Duplicates Detected</div>
              <div className="font-mono text-lg font-bold">{preview.job.duplicateRows}</div>
            </div>
          </div>

          {preview.errors.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase text-rose-700">Row-Level Validation Errors</h4>
              <div className="overflow-x-auto rounded-lg border border-rose-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-rose-200 bg-rose-50 text-rose-700">
                    <tr>
                      <th className="px-3 py-2">Row #</th>
                      <th className="px-3 py-2">Field</th>
                      <th className="px-3 py-2">Error Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rose-100">
                    {preview.errors.slice(0, 25).map((err, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-mono">{err.rowNumber}</td>
                        <td className="px-3 py-2 font-mono">{err.field ?? '—'}</td>
                        <td className="px-3 py-2 text-rose-800">{err.errorMessage}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">Recent Import Jobs</h3>
        </div>
        {jobsQuery.isLoading ? (
          <LoadingSkeleton rows={4} />
        ) : jobsQuery.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load import jobs" onRetry={() => void jobsQuery.refetch()} />
          </div>
        ) : !jobsQuery.data?.data.length ? (
          <EmptyState
            title="No bulk imports yet"
            description="Upload a CSV or Excel file above to preview and import records."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">File</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Valid / Total</th>
                  <th className="px-4 py-3 text-right">Failed</th>
                  <th className="px-4 py-3 text-right">Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {jobsQuery.data.data.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-slate-500">
                      {new Date(job.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-medium">{job.importType}</td>
                    <td className="px-4 py-3">{job.fileName}</td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          job.status === 'COMPLETED'
                            ? 'emerald'
                            : job.status === 'PARTIALLY_COMPLETED' || job.status === 'PREVIEWED'
                              ? 'amber'
                              : 'rose'
                        }
                      >
                        {job.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {job.validRows} / {job.totalRows}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-rose-700">{job.failedRows}</td>
                    <td className="px-4 py-3 text-right">
                      {job.failedRows > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void apiDownloadFile(
                              `/imports/${job.id}/errors?format=csv`,
                              `import-errors-${job.id}.csv`,
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" />
                          CSV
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
    </div>
  );
}
