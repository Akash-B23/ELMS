import React from 'react';
import { Link } from 'react-router-dom';
import { Building2, FileSearch, ShieldCheck, UserCircle, Users } from 'lucide-react';
import { PERMISSIONS } from '@elms/shared';
import { useAuth } from '../auth/AuthContext';
import { Badge, Card } from '../../components/ui/primitives';

export function OverviewPage() {
  const { user, hasPermission } = useAuth();

  const modules = [
    {
      title: 'Employee Directory',
      description: 'Browse, search, and manage employees within your authorized scope.',
      to: '/employees',
      icon: Users,
      show: hasPermission(PERMISSIONS.EMPLOYEE_READ),
    },
    {
      title: 'Organization Structure',
      description: 'Configure departments, designations, locations, and employment types.',
      to: '/admin/structure',
      icon: Building2,
      show: hasPermission(PERMISSIONS.SETTINGS_MANAGE),
    },
    {
      title: 'Roles & Permissions',
      description: 'Configure custom roles, granular permissions, and data scopes.',
      to: '/admin/roles',
      icon: ShieldCheck,
      show: hasPermission(PERMISSIONS.ROLE_MANAGE),
    },
    {
      title: 'Audit Logs',
      description: 'Review immutable security, directory, and configuration audit entries.',
      to: '/admin/audit',
      icon: FileSearch,
      show: hasPermission(PERMISSIONS.AUDIT_READ),
    },
    {
      title: 'Profile & Security',
      description: 'Manage two-factor authentication (TOTP) and active sessions.',
      to: '/profile',
      icon: UserCircle,
      show: true,
    },
  ].filter((m) => m.show);

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="emerald">Phase 1 Foundation Active</Badge>
              <Badge tone="slate">{user?.organization.code}</Badge>
            </div>
            <h2 className="mt-3 text-xl font-semibold text-slate-900">
              Welcome, {user?.employeeProfile?.legalName ?? user?.officialEmail}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Organization: <span className="font-medium text-slate-900">{user?.organization.name}</span> · Default
              Timezone: <span className="font-mono text-xs">{user?.organization.defaultTimezone}</span>
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>Last Login</div>
            <div className="font-medium text-slate-800">
              {user?.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'First session'}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((mod) => {
          const Icon = mod.icon;
          return (
            <Link key={mod.to} to={mod.to} className="group">
              <Card className="h-full p-5 transition-colors group-hover:border-indigo-300 group-hover:bg-indigo-50/30">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-sm font-semibold text-slate-900">{mod.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{mod.description}</p>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
