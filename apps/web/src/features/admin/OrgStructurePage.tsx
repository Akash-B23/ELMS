import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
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
} from '../../components/ui/primitives';

type TabKey = 'departments' | 'designations' | 'locations' | 'employment-types';

interface StructureItem {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  level?: number;
  country?: string;
  timezone?: string;
}

export function OrgStructurePage() {
  const [tab, setTab] = useState<TabKey>('departments');
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [level, setLevel] = useState('1');
  const [country, setCountry] = useState('United States');
  const [timezone, setTimezone] = useState('America/New_York');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['structure', tab],
    queryFn: async () => (await apiFetch<StructureItem[]>(`/admin/structure/${tab}`)).data,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = { name, code };
      if (tab === 'designations') payload.level = Number(level) || 1;
      if (tab === 'locations') {
        payload.country = country;
        payload.timezone = timezone;
      }
      return apiFetch(`/admin/structure/${tab}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['structure', tab] });
      setCreateOpen(false);
      setName('');
      setCode('');
      setErrMsg(null);
    },
    onError: (err) => setErrMsg(err instanceof ApiClientError ? err.message : 'Failed to save'),
  });

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'departments', label: 'Departments' },
    { key: 'designations', label: 'Designations' },
    { key: 'locations', label: 'Locations' },
    { key: 'employment-types', label: 'Employment Types' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <Button
              key={t.key}
              variant={tab === t.key ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </Button>
          ))}
        </div>
        <Button
          onClick={() => {
            setErrMsg(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Add {tabs.find((t) => t.key === tab)?.label.slice(0, -1)}
        </Button>
      </div>

      <Card className="overflow-hidden">
        {query.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : query.isError ? (
          <div className="p-4">
            <ErrorState message="Failed to load structure items" onRetry={() => void query.refetch()} />
          </div>
        ) : !query.data?.length ? (
          <EmptyState title="No items configured" description="Add your first organization structure item." />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Name</th>
                {tab === 'designations' && <th className="px-4 py-3">Level</th>}
                {tab === 'locations' && <th className="px-4 py-3">Country / Timezone</th>}
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {query.data.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700">{item.code}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{item.name}</td>
                  {tab === 'designations' && <td className="px-4 py-3">{item.level}</td>}
                  {tab === 'locations' && (
                    <td className="px-4 py-3 text-slate-600">
                      {item.country} ({item.timezone})
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <Badge tone={item.isActive ? 'emerald' : 'slate'}>
                      {item.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={createOpen} title="Add Structure Item" onClose={() => setCreateOpen(false)}>
        <div className="space-y-4">
          {errMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{errMsg}</div>
          )}
          <div>
            <Label>Code</Label>
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ENG" />
          </div>
          <div>
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Engineering" />
          </div>
          {tab === 'designations' && (
            <div>
              <Label>Hierarchy Level (1–20)</Label>
              <Input type="number" min={1} max={20} value={level} onChange={(e) => setLevel(e.target.value)} />
            </div>
          )}
          {tab === 'locations' && (
            <>
              <div>
                <Label>Country</Label>
                <Input value={country} onChange={(e) => setCountry(e.target.value)} />
              </div>
              <div>
                <Label>Timezone</Label>
                <Input value={timezone} onChange={(e) => setTimezone(e.target.value)} />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
