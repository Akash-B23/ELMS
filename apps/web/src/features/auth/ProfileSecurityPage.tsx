import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, Smartphone, Trash2 } from 'lucide-react';
import { apiFetch, ApiClientError } from '../../lib/api-client';
import { useAuth } from './AuthContext';
import { Badge, Button, Card, ErrorState, Input, Label, LoadingSkeleton } from '../../components/ui/primitives';

interface UserSessionItem {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

export function ProfileSecurityPage() {
  const { user, refreshProfile, logout } = useAuth();
  const queryClient = useQueryClient();
  const [mfaQr, setMfaQr] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: async () => (await apiFetch<UserSessionItem[]>('/auth/sessions')).data,
  });

  const setupMfaMutation = useMutation({
    mutationFn: async () => (await apiFetch<{ secret: string; qrCodeDataUrl: string }>('/auth/mfa/setup', { method: 'POST' })).data,
    onSuccess: (data) => {
      setMfaQr(data);
      setFeedback(null);
    },
  });

  const enableMfaMutation = useMutation({
    mutationFn: async (code: string) => apiFetch('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ code }) }),
    onSuccess: async () => {
      setMfaQr(null);
      setTotpCode('');
      await refreshProfile();
      setFeedback({ type: 'ok', msg: 'Two-factor authentication (TOTP) enabled.' });
    },
    onError: (err) => setFeedback({ type: 'err', msg: err instanceof ApiClientError ? err.message : 'Failed to enable MFA' }),
  });

  const disableMfaMutation = useMutation({
    mutationFn: async (code: string) => apiFetch('/auth/mfa/disable', { method: 'POST', body: JSON.stringify({ code }) }),
    onSuccess: async () => {
      setTotpCode('');
      await refreshProfile();
      setFeedback({ type: 'ok', msg: 'Two-factor authentication disabled.' });
    },
    onError: (err) => setFeedback({ type: 'err', msg: err instanceof ApiClientError ? err.message : 'Failed to disable MFA' }),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: async (id: string) => apiFetch(`/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] }),
  });

  const logoutAllMutation = useMutation({
    mutationFn: async () => apiFetch('/auth/logout-all', { method: 'POST' }),
    onSuccess: () => void logout(),
  });

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <h2 className="text-base font-semibold text-slate-900">Account & Employment Profile</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
          <div>
            <div className="text-xs text-slate-500">Legal Name</div>
            <div className="font-medium text-slate-900">{user?.employeeProfile?.legalName ?? '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Employee ID</div>
            <div className="font-mono font-medium text-slate-900">{user?.employeeProfile?.employeeId ?? user?.employeeCodeLogin ?? '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Official Email</div>
            <div className="font-medium text-slate-900">{user?.officialEmail}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Department</div>
            <div className="font-medium text-slate-900">{user?.employeeProfile?.department.name ?? '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Designation</div>
            <div className="font-medium text-slate-900">{user?.employeeProfile?.designation.name ?? '—'}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Location & Timezone</div>
            <div className="font-medium text-slate-900">
              {user?.employeeProfile ? `${user.employeeProfile.location.name} (${user.employeeProfile.timezone})` : '—'}
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Multi-Factor Authentication (TOTP)</h2>
              <p className="text-xs text-slate-500">Protect your account with an authenticator app.</p>
            </div>
          </div>
          <Badge tone={user?.mfaEnabled ? 'emerald' : 'slate'}>
            {user?.mfaEnabled ? 'MFA Enabled' : 'MFA Disabled'}
          </Badge>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-lg border px-3 py-2 text-sm ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {feedback.msg}
          </div>
        )}

        <div className="mt-4">
          {!user?.mfaEnabled && !mfaQr && (
            <Button onClick={() => setupMfaMutation.mutate()} disabled={setupMfaMutation.isPending}>
              <Smartphone className="h-4 w-4" />
              Configure Authenticator App
            </Button>
          )}

          {mfaQr && (
            <div className="mt-3 space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm text-slate-700">Scan this QR code in Google Authenticator, 1Password, or Authy:</p>
              <img src={mfaQr.qrCodeDataUrl} alt="MFA QR Code" className="h-40 w-40 rounded border bg-white p-2" />
              <p className="font-mono text-xs text-slate-600">Manual key: {mfaQr.secret}</p>
              <div className="flex max-w-xs gap-2">
                <Input
                  placeholder="6-digit code"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                />
                <Button onClick={() => enableMfaMutation.mutate(totpCode)} disabled={enableMfaMutation.isPending}>
                  Enable
                </Button>
              </div>
            </div>
          )}

          {user?.mfaEnabled && (
            <div className="mt-3 flex max-w-sm items-end gap-2">
              <div className="flex-1">
                <Label>Enter 6-digit code to disable MFA</Label>
                <Input
                  placeholder="123456"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                />
              </div>
              <Button variant="danger" onClick={() => disableMfaMutation.mutate(totpCode)}>
                Disable MFA
              </Button>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Active Sessions</h2>
            <p className="text-xs text-slate-500">Manage devices currently signed into your account.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => logoutAllMutation.mutate()}>
            Sign Out All Devices
          </Button>
        </div>

        <div className="mt-4">
          {sessionsQuery.isLoading ? (
            <LoadingSkeleton rows={3} />
          ) : sessionsQuery.isError ? (
            <ErrorState message="Failed to load sessions" onRetry={() => void sessionsQuery.refetch()} />
          ) : (
            <div className="divide-y divide-slate-200">
              {sessionsQuery.data?.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-3 text-sm">
                  <div>
                    <div className="font-medium text-slate-900">{s.userAgent || 'Browser / API Session'}</div>
                    <div className="text-xs text-slate-500">
                      IP: {s.ipAddress || 'unknown'} · Last active: {new Date(s.lastUsedAt).toLocaleString()}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => revokeSessionMutation.mutate(s.id)}
                    aria-label="Revoke session"
                  >
                    <Trash2 className="h-4 w-4 text-rose-600" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
