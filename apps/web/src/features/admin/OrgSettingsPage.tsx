import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { apiFetch, ApiClientError } from '../../lib/api-client';
import { Button, Card, ErrorState, Input, Label, LoadingSkeleton, Select } from '../../components/ui/primitives';

interface SmtpConfigData {
  provider: 'SMTP' | 'SES_SMTP';
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass?: string;
  hasPassword?: boolean;
  fromName: string;
  fromEmail: string;
}

interface OrgSettingsData {
  selfRegistrationEnabled: boolean;
  allowEmployeeIdLogin: boolean;
  passwordMinLength: number;
  maxFailedLogins: number;
  lockoutDurationMinutes: number;
  maxConcurrentSessions: number;
  leaveYearType: 'CALENDAR' | 'FINANCIAL';
  leaveYearStartMonth: number;
  pendingBalanceStrategy: 'RESERVE_ON_SUBMIT' | 'DEDUCT_ON_APPROVAL';
  smtpConfigJson?: SmtpConfigData | null;
}

export function OrgSettingsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<OrgSettingsData | null>(null);
  const [smtpEnabled, setSmtpEnabled] = useState(false);
  const [smtpForm, setSmtpForm] = useState<SmtpConfigData>({
    provider: 'SMTP',
    host: 'localhost',
    port: 1025,
    secure: false,
    user: '',
    pass: '',
    fromName: 'ELMS Notifications',
    fromEmail: 'noreply@elms.local',
  });
  const [msg, setMsg] = useState<string | null>(null);

  const settingsQuery = useQuery({
    queryKey: ['organizations', 'settings'],
    queryFn: async () => (await apiFetch<OrgSettingsData>('/organizations/settings')).data,
  });

  useEffect(() => {
    if (settingsQuery.data) {
      setForm(settingsQuery.data);
      if (settingsQuery.data.smtpConfigJson) {
        setSmtpEnabled(true);
        setSmtpForm({
          ...settingsQuery.data.smtpConfigJson,
          pass: '',
        });
      } else {
        setSmtpEnabled(false);
      }
    }
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form) return;
      const { smtpConfigJson: _ignored, ...rest } = form;
      return apiFetch('/organizations/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          ...rest,
          smtpConfigJson: smtpEnabled
            ? {
                provider: smtpForm.provider,
                host: smtpForm.host,
                port: Number(smtpForm.port),
                secure: smtpForm.secure,
                user: smtpForm.user,
                ...(smtpForm.pass ? { pass: smtpForm.pass } : {}),
                fromName: smtpForm.fromName,
                fromEmail: smtpForm.fromEmail,
              }
            : null,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organizations', 'settings'] });
      setMsg('Organization settings saved.');
    },
    onError: (err) => setMsg(err instanceof ApiClientError ? err.message : 'Save failed'),
  });

  if (settingsQuery.isLoading || !form) return <LoadingSkeleton rows={6} />;
  if (settingsQuery.isError) return <ErrorState message="Unable to load settings" />;

  return (
    <Card className="p-6 max-w-3xl space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Organization & Security Settings</h2>
        <p className="text-xs text-slate-500">Configurable defaults for authentication, sessions, and leave year.</p>
      </div>

      {msg && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-800">{msg}</div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex items-center gap-2.5 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={form.selfRegistrationEnabled}
            onChange={(e) => setForm({ ...form, selfRegistrationEnabled: e.target.checked })}
          />
          Enable Self-Registration
        </label>
        <label className="flex items-center gap-2.5 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={form.allowEmployeeIdLogin}
            onChange={(e) => setForm({ ...form, allowEmployeeIdLogin: e.target.checked })}
          />
          Allow Employee ID Login
        </label>

        <div>
          <Label>Minimum Password Length</Label>
          <Input
            type="number"
            min={8}
            max={64}
            value={form.passwordMinLength}
            onChange={(e) => setForm({ ...form, passwordMinLength: Number(e.target.value) })}
          />
        </div>
        <div>
          <Label>Max Failed Logins Before Lockout</Label>
          <Input
            type="number"
            min={3}
            max={20}
            value={form.maxFailedLogins}
            onChange={(e) => setForm({ ...form, maxFailedLogins: Number(e.target.value) })}
          />
        </div>
        <div>
          <Label>Lockout Duration (Minutes)</Label>
          <Input
            type="number"
            min={1}
            value={form.lockoutDurationMinutes}
            onChange={(e) => setForm({ ...form, lockoutDurationMinutes: Number(e.target.value) })}
          />
        </div>
        <div>
          <Label>Max Concurrent Sessions</Label>
          <Input
            type="number"
            min={1}
            max={20}
            value={form.maxConcurrentSessions}
            onChange={(e) => setForm({ ...form, maxConcurrentSessions: Number(e.target.value) })}
          />
        </div>
        <div>
          <Label>Leave Year Type</Label>
          <Select
            value={form.leaveYearType}
            onChange={(e) => setForm({ ...form, leaveYearType: e.target.value as 'CALENDAR' | 'FINANCIAL' })}
          >
            <option value="CALENDAR">Calendar Year</option>
            <option value="FINANCIAL">Financial Year</option>
          </Select>
        </div>
        <div>
          <Label>Pending Balance Strategy</Label>
          <Select
            value={form.pendingBalanceStrategy}
            onChange={(e) =>
              setForm({
                ...form,
                pendingBalanceStrategy: e.target.value as 'RESERVE_ON_SUBMIT' | 'DEDUCT_ON_APPROVAL',
              })
            }
          >
            <option value="RESERVE_ON_SUBMIT">Reserve on Submission</option>
            <option value="DEDUCT_ON_APPROVAL">Deduct Only on Approval</option>
          </Select>
        </div>
      </div>

      <div className="border-t border-slate-200 pt-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Email Delivery Override (SMTP / Amazon SES)</h3>
            <p className="text-xs text-slate-500">
              Optional tenant SMTP/SES credentials; defaults to environment Mailpit/SMTP when disabled.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={smtpEnabled}
              onChange={(e) => setSmtpEnabled(e.target.checked)}
            />
            Enable Org SMTP Override
          </label>
        </div>

        {smtpEnabled && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Provider</Label>
              <Select
                value={smtpForm.provider}
                onChange={(e) =>
                  setSmtpForm({ ...smtpForm, provider: e.target.value as 'SMTP' | 'SES_SMTP' })
                }
              >
                <option value="SMTP">Standard SMTP</option>
                <option value="SES_SMTP">Amazon SES (SMTP)</option>
              </Select>
            </div>
            <div>
              <Label>SMTP Host</Label>
              <Input
                value={smtpForm.host}
                onChange={(e) => setSmtpForm({ ...smtpForm, host: e.target.value })}
              />
            </div>
            <div>
              <Label>SMTP Port</Label>
              <Input
                type="number"
                value={smtpForm.port}
                onChange={(e) => setSmtpForm({ ...smtpForm, port: Number(e.target.value) })}
              />
            </div>
            <div className="flex items-center pt-5">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={smtpForm.secure}
                  onChange={(e) => setSmtpForm({ ...smtpForm, secure: e.target.checked })}
                />
                Use TLS (port 465)
              </label>
            </div>
            <div>
              <Label>Username</Label>
              <Input
                value={smtpForm.user}
                onChange={(e) => setSmtpForm({ ...smtpForm, user: e.target.value })}
              />
            </div>
            <div>
              <Label>
                Password {smtpForm.hasPassword ? '(saved — leave blank to keep)' : ''}
              </Label>
              <Input
                type="password"
                value={smtpForm.pass ?? ''}
                onChange={(e) => setSmtpForm({ ...smtpForm, pass: e.target.value })}
              />
            </div>
            <div>
              <Label>Sender Name</Label>
              <Input
                value={smtpForm.fromName}
                onChange={(e) => setSmtpForm({ ...smtpForm, fromName: e.target.value })}
              />
            </div>
            <div>
              <Label>Sender Email</Label>
              <Input
                type="email"
                value={smtpForm.fromEmail}
                onChange={(e) => setSmtpForm({ ...smtpForm, fromEmail: e.target.value })}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
          <Save className="h-4 w-4" />
          Save Settings
        </Button>
      </div>
    </Card>
  );
}
