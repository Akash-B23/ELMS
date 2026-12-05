import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save } from 'lucide-react';
import { DATA_SCOPES, type DataScope } from '@elms/shared';
import { apiFetch, ApiClientError } from '../../lib/api-client';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Label,
  LoadingSkeleton,
  Modal,
  Select,
} from '../../components/ui/primitives';

interface PermissionDef {
  id: string;
  code: string;
  module: string;
  description: string;
}

interface RoleRecord {
  id: string;
  name: string;
  code: string;
  isSystem: boolean;
  description: string | null;
  rolePermissions: Array<{ scope: DataScope; permission: PermissionDef }>;
  _count: { userRoles: number };
}

export function RolesPage() {
  const queryClient = useQueryClient();
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [draftScopes, setDraftScopes] = useState<Record<string, DataScope | ''>>({});
  const [createOpen, setCreateOpen] = useState(false);
  const [roleName, setRoleName] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await apiFetch<RoleRecord[]>('/roles')).data,
  });

  const permissionsQuery = useQuery({
    queryKey: ['permissions'],
    queryFn: async () => (await apiFetch<PermissionDef[]>('/roles/permissions')).data,
  });

  const selectedRole = rolesQuery.data?.find((r) => r.id === selectedRoleId) ?? rolesQuery.data?.[0] ?? null;

  const selectRole = (role: RoleRecord) => {
    setSelectedRoleId(role.id);
    const map: Record<string, DataScope | ''> = {};
    for (const rp of role.rolePermissions) {
      map[rp.permission.code] = rp.scope;
    }
    setDraftScopes(map);
    setFeedback(null);
  };

  const effectiveMap: Record<string, DataScope | ''> = React.useMemo(() => {
    if (!selectedRole) return {};
    if (selectedRoleId === selectedRole.id && Object.keys(draftScopes).length > 0) return draftScopes;
    const map: Record<string, DataScope | ''> = {};
    for (const rp of selectedRole.rolePermissions) {
      map[rp.permission.code] = rp.scope;
    }
    return map;
  }, [selectedRole, selectedRoleId, draftScopes]);

  const savePermissionsMutation = useMutation({
    mutationFn: async () => {
      if (!selectedRole) return;
      const permissions = Object.entries(effectiveMap)
        .filter(([, scope]) => Boolean(scope))
        .map(([permissionCode, scope]) => ({ permissionCode, scope }));
      return apiFetch(`/roles/${selectedRole.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      setFeedback('Role permissions updated.');
    },
    onError: (err) => setFeedback(err instanceof ApiClientError ? err.message : 'Failed to update permissions'),
  });

  const createRoleMutation = useMutation({
    mutationFn: async () =>
      apiFetch('/roles', {
        method: 'POST',
        body: JSON.stringify({ name: roleName, code: roleCode }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      setCreateOpen(false);
      setRoleName('');
      setRoleCode('');
    },
  });

  if (rolesQuery.isLoading || permissionsQuery.isLoading) {
    return <LoadingSkeleton rows={6} />;
  }
  if (rolesQuery.isError || permissionsQuery.isError) {
    return <ErrorState message="Failed to load roles and permissions" />;
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="p-4 lg:col-span-1">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Roles</h2>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Custom Role
          </Button>
        </div>
        <div className="mt-3 space-y-1.5">
          {rolesQuery.data?.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => selectRole(role)}
              className={`w-full rounded-lg border px-3 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                selectedRole?.id === role.id
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium">{role.name}</span>
                {role.isSystem && <Badge tone="slate">System</Badge>}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                <span className="font-mono">{role.code}</span> · {role._count.userRoles} users
              </div>
            </button>
          ))}
        </div>
      </Card>

      <Card className="p-5 lg:col-span-2">
        {selectedRole && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{selectedRole.name} Permissions</h2>
                <p className="text-xs text-slate-500">Assign backend permissions and data scopes.</p>
              </div>
              <Button onClick={() => savePermissionsMutation.mutate()} disabled={savePermissionsMutation.isPending}>
                <Save className="h-4 w-4" />
                Save Matrix
              </Button>
            </div>

            {feedback && (
              <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
                {feedback}
              </div>
            )}

            <div className="mt-4 divide-y divide-slate-200">
              {permissionsQuery.data?.map((perm) => (
                <div key={perm.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-800">{perm.code}</div>
                    <div className="text-xs text-slate-500">{perm.description}</div>
                  </div>
                  <Select
                    className="w-40 h-9 text-xs"
                    value={effectiveMap[perm.code] ?? ''}
                    onChange={(e) => {
                      setSelectedRoleId(selectedRole.id);
                      setDraftScopes({
                        ...effectiveMap,
                        [perm.code]: (e.target.value as DataScope) || '',
                      });
                    }}
                  >
                    <option value="">Denied</option>
                    {DATA_SCOPES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Modal open={createOpen} title="Create Custom Role" onClose={() => setCreateOpen(false)}>
        <div className="space-y-4">
          <div>
            <Label>Role Name</Label>
            <Input value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="Department Head" />
          </div>
          <div>
            <Label>Role Code</Label>
            <Input
              value={roleCode}
              onChange={(e) => setRoleCode(e.target.value.toUpperCase())}
              placeholder="DEPT_HEAD"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createRoleMutation.mutate()} disabled={createRoleMutation.isPending}>
              Create Role
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
