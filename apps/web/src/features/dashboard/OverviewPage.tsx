import React from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ClipboardList,
  FileSearch,
  FileText,
  GitBranch,
  ShieldCheck,
  Tags,
  UserCheck,
  UserCircle,
  Users,
  Wallet,
} from 'lucide-react';
import { PERMISSIONS } from '@elms/shared';
import { useAuth } from '../auth/AuthContext';
import { Badge, Card } from '../../components/ui/primitives';

export function OverviewPage() {
  const { user, hasPermission } = useAuth();

  const modules = [
    {
      title: 'Apply Leave',
      description: 'Submit full-day, half-day, or hourly leave with live calculation & balance preview.',
      to: '/leaves/apply',
      icon: CalendarPlus,
      show: hasPermission(PERMISSIONS.LEAVE_APPLY),
    },
    {
      title: 'My Leave Applications',
      description: 'Track leave requests, day-by-day breakdowns, drafts, and attachments.',
      to: '/leaves',
      icon: ClipboardList,
      show: hasPermission(PERMISSIONS.LEAVE_READ),
    },
    {
      title: 'Leave Balances & Ledger',
      description: 'Inspect available balances, pending reservations, and append-only ledger history.',
      to: '/balances',
      icon: Wallet,
      show: hasPermission(PERMISSIONS.BALANCE_READ),
    },
    {
      title: 'Holiday Calendar',
      description: 'View upcoming public and company holidays for your location.',
      to: '/holidays',
      icon: CalendarDays,
      show: true,
    },
    {
      title: 'Team Overview',
      description: 'Monitor direct reports on leave today, upcoming absences, and team balances.',
      to: '/team',
      icon: Users,
      show: hasPermission(PERMISSIONS.LEAVE_APPROVE),
    },
    {
      title: 'Pending Approvals',
      description: 'Approve, reject with reason, request info, or reassign routed leave requests.',
      to: '/approvals',
      icon: CheckSquare,
      show: hasPermission(PERMISSIONS.LEAVE_APPROVE),
    },
    {
      title: 'Team Calendar',
      description: 'Scope-filtered monthly calendar of team leaves and organization holidays.',
      to: '/team-calendar',
      icon: CalendarDays,
      show: hasPermission(PERMISSIONS.LEAVE_READ),
    },
    {
      title: 'Approval Delegations',
      description: 'Delegate approval authority with date ranges and optional leave-type scope.',
      to: '/delegations',
      icon: UserCheck,
      show: hasPermission(PERMISSIONS.DELEGATION_MANAGE),
    },
    {
      title: 'Approval Workflows',
      description: 'Configure sequential, parallel, and conditional routing with SLA escalations.',
      to: '/admin/workflows',
      icon: GitBranch,
      show: hasPermission(PERMISSIONS.POLICY_MANAGE),
    },
    {
      title: 'Leave Types',
      description: 'Configure dynamic leave types, categories, pay rules, and attachments.',
      to: '/admin/leave-types',
      icon: Tags,
      show: hasPermission(PERMISSIONS.LEAVE_TYPE_MANAGE),
    },
    {
      title: 'Leave Policies',
      description: 'Manage versioned policies, accrual, proration, sandwich, and carry-forward rules.',
      to: '/admin/policies',
      icon: FileText,
      show: hasPermission(PERMISSIONS.POLICY_MANAGE),
    },
    {
      title: 'Calendars & Shifts',
      description: 'Configure work schedules, rotating shifts, and CSV-imported holiday calendars.',
      to: '/admin/calendars',
      icon: CalendarDays,
      show: hasPermission(PERMISSIONS.CALENDAR_MANAGE),
    },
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
              <Badge tone="emerald">Phase 4 Approval Engine Active</Badge>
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
