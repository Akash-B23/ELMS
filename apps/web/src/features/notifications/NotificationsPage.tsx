import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Lock, Mail, Settings2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PERMISSIONS } from '@elms/shared';
import { ApiClientError, apiFetch } from '../../lib/api-client';
import { useAuth } from '../auth/AuthContext';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from '../../components/ui/primitives';

interface NotificationItem {
  id: string;
  eventKey: string;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

interface PreferenceItem {
  eventKey: string;
  label: string;
  description: string;
  isMandatory: boolean;
  emailEnabled: boolean;
  inAppEnabled: boolean;
}

interface EmailLogItem {
  id: string;
  recipientEmail: string;
  eventKey: string;
  subject: string;
  status: 'QUEUED' | 'SENT' | 'FAILED';
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

export function NotificationsPage() {
  const { hasPermission } = useAuth();
  const canManageSettings = hasPermission(PERMISSIONS.SETTINGS_MANAGE);
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'inbox' | 'preferences' | 'email-logs'>('inbox');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const inboxQuery = useQuery({
    queryKey: ['notifications', 'inbox', page, unreadOnly],
    enabled: tab === 'inbox',
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        ...(unreadOnly ? { unreadOnly: 'true' } : {}),
      });
      return apiFetch<{ items: NotificationItem[]; unreadCount: number }>(`/notifications?${params.toString()}`);
    },
  });

  const prefsQuery = useQuery({
    queryKey: ['notifications', 'preferences'],
    enabled: tab === 'preferences',
    queryFn: async () => (await apiFetch<PreferenceItem[]>('/notifications/preferences')).data,
  });

  const emailLogsQuery = useQuery({
    queryKey: ['notifications', 'email-logs', page],
    enabled: tab === 'email-logs' && canManageSettings,
    queryFn: async () => apiFetch<EmailLogItem[]>(`/notifications/email-logs?page=${page}&limit=15`),
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-employee'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: async () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: async () => {
      setFeedback({ type: 'ok', msg: 'All notifications marked as read.' });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-employee'] });
    },
  });

  const updatePrefMutation = useMutation({
    mutationFn: async (pref: { eventKey: string; emailEnabled: boolean; inAppEnabled: boolean }) =>
      apiFetch<PreferenceItem[]>('/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({ preferences: [pref] }),
      }),
    onSuccess: async () => {
      setFeedback({ type: 'ok', msg: 'Notification preferences updated.' });
      await queryClient.invalidateQueries({ queryKey: ['notifications', 'preferences'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiClientError ? err.message : 'Unable to update preferences',
      });
    },
  });

  const inboxItems = inboxQuery.data?.data.items ?? [];
  const inboxUnread = inboxQuery.data?.data.unreadCount ?? 0;
  const inboxMeta = inboxQuery.data?.meta;

  const emailLogs = emailLogsQuery.data?.data ?? [];
  const emailLogsMeta = emailLogsQuery.data?.meta;

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={tab === 'inbox' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setTab('inbox');
              setPage(1);
              setFeedback(null);
            }}
          >
            <Bell className="h-3.5 w-3.5" />
            Notification Center {inboxUnread > 0 ? `(${inboxUnread})` : ''}
          </Button>
          <Button
            variant={tab === 'preferences' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setTab('preferences');
              setFeedback(null);
            }}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Preferences
          </Button>
          {canManageSettings && (
            <Button
              variant={tab === 'email-logs' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => {
                setTab('email-logs');
                setPage(1);
                setFeedback(null);
              }}
            >
              <Mail className="h-3.5 w-3.5" />
              Email Delivery Logs
            </Button>
          )}
        </div>

        {tab === 'inbox' && (
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => {
                  setUnreadOnly(e.target.checked);
                  setPage(1);
                }}
              />
              Unread only
            </label>
            <Button
              variant="outline"
              size="sm"
              disabled={inboxUnread === 0 || markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark All Read
            </Button>
          </div>
        )}
      </Card>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {tab === 'inbox' && (
        <Card className="overflow-hidden">
          {inboxQuery.isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : inboxQuery.isError ? (
            <div className="p-4">
              <ErrorState message="Failed to load notifications" onRetry={() => void inboxQuery.refetch()} />
            </div>
          ) : inboxItems.length === 0 ? (
            <EmptyState
              title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
              description="Leave submission receipts, approval decisions, and alerts will appear here."
            />
          ) : (
            <>
              <div className="divide-y divide-slate-200">
                {inboxItems.map((n) => (
                  <div
                    key={n.id}
                    className={`flex flex-wrap items-start justify-between gap-4 px-5 py-4 ${
                      n.isRead ? 'bg-white' : 'bg-indigo-50/40'
                    }`}
                  >
                    <div className="space-y-1 max-w-3xl">
                      <div className="flex items-center gap-2">
                        {!n.isRead && <span className="h-2 w-2 rounded-full bg-indigo-600" />}
                        <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                        <Badge tone="slate">{n.eventKey}</Badge>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{n.body}</p>
                      <div className="font-mono text-[11px] text-slate-400">
                        {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {n.entityType === 'leave_application' && (
                        <Link to={n.eventKey === 'APPROVAL_REQUIRED' ? '/approvals' : '/leaves'}>
                          <Button size="sm" variant="outline">
                            View
                          </Button>
                        </Link>
                      )}
                      {!n.isRead && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={markReadMutation.isPending}
                          onClick={() => markReadMutation.mutate(n.id)}
                        >
                          Mark read
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {inboxMeta && inboxMeta.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page {inboxMeta.page} of {inboxMeta.totalPages} ({inboxMeta.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= inboxMeta.totalPages}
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
      )}

      {tab === 'preferences' && (
        <Card className="overflow-hidden">
          {prefsQuery.isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : prefsQuery.isError || !prefsQuery.data ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load notification preferences"
                onRetry={() => void prefsQuery.refetch()}
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              <div className="bg-slate-50 px-5 py-3 text-xs text-slate-600">
                Mandatory security and approval decision notifications are locked on to protect account integrity and leave SLAs.
              </div>
              {prefsQuery.data.map((pref) => (
                <div key={pref.eventKey} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="max-w-xl">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{pref.label}</span>
                      {pref.isMandatory && (
                        <Badge tone="amber">
                          <Lock className="mr-1 h-3 w-3" />
                          Mandatory
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">{pref.description}</p>
                  </div>

                  <div className="flex items-center gap-6 text-xs font-medium text-slate-700">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pref.inAppEnabled}
                        disabled={pref.isMandatory || updatePrefMutation.isPending}
                        onChange={(e) =>
                          updatePrefMutation.mutate({
                            eventKey: pref.eventKey,
                            inAppEnabled: e.target.checked,
                            emailEnabled: pref.emailEnabled,
                          })
                        }
                      />
                      In-App
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={pref.emailEnabled}
                        disabled={pref.isMandatory || updatePrefMutation.isPending}
                        onChange={(e) =>
                          updatePrefMutation.mutate({
                            eventKey: pref.eventKey,
                            inAppEnabled: pref.inAppEnabled,
                            emailEnabled: e.target.checked,
                          })
                        }
                      />
                      Email
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'email-logs' && canManageSettings && (
        <Card className="overflow-hidden">
          {emailLogsQuery.isLoading ? (
            <LoadingSkeleton rows={6} />
          ) : emailLogsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                message="Failed to load email delivery logs"
                onRetry={() => void emailLogsQuery.refetch()}
              />
            </div>
          ) : emailLogs.length === 0 ? (
            <EmptyState
              title="No email delivery logs yet"
              description="Queued, sent, and failed SMTP email delivery attempts appear here."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Timestamp</th>
                      <th className="px-4 py-3 font-medium">Recipient</th>
                      <th className="px-4 py-3 font-medium">Event</th>
                      <th className="px-4 py-3 font-medium">Subject</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Attempts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {emailLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-slate-800">{log.recipientEmail}</td>
                        <td className="px-4 py-3 font-mono text-slate-600">{log.eventKey}</td>
                        <td className="px-4 py-3 text-slate-800">
                          <div>{log.subject}</div>
                          {log.lastError && (
                            <div className="mt-0.5 text-[11px] text-rose-600">{log.lastError}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              log.status === 'SENT'
                                ? 'emerald'
                                : log.status === 'FAILED'
                                  ? 'rose'
                                  : 'amber'
                            }
                          >
                            {log.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-mono">{log.attempts}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {emailLogsMeta && emailLogsMeta.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page {emailLogsMeta.page} of {emailLogsMeta.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page >= emailLogsMeta.totalPages}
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
      )}
    </div>
  );
}
