import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CalendarPlus,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileSearch,
  FileSpreadsheet,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Scale,
  Settings,
  ShieldCheck,
  Tags,
  UserCheck,
  UserCircle,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { PERMISSIONS } from '@elms/shared';
import { useAuth } from '../../features/auth/AuthContext';
import { NotificationBell } from '../../features/notifications/NotificationBell';
import { Badge } from '../ui/primitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/leaves/apply', label: 'Apply Leave', icon: CalendarPlus, permission: PERMISSIONS.LEAVE_APPLY },
  { to: '/leaves', label: 'My Leave', icon: ClipboardList, permission: PERMISSIONS.LEAVE_READ },
  { to: '/my-calendar', label: 'My Calendar', icon: CalendarDays, permission: PERMISSIONS.LEAVE_READ },
  { to: '/balances', label: 'Leave Balances', icon: Wallet, permission: PERMISSIONS.BALANCE_READ },
  { to: '/holidays', label: 'Holiday Calendar', icon: CalendarDays },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/team', label: 'Team Overview', icon: Users, permission: PERMISSIONS.LEAVE_APPROVE },
  { to: '/approvals', label: 'Pending Approvals', icon: CheckSquare, permission: PERMISSIONS.LEAVE_APPROVE },
  { to: '/team-calendar', label: 'Team Calendar', icon: CalendarDays, permission: PERMISSIONS.LEAVE_READ },
  { to: '/delegations', label: 'Delegations', icon: UserCheck, permission: PERMISSIONS.DELEGATION_MANAGE },
  { to: '/employees', label: 'Employees', icon: Users, permission: PERMISSIONS.EMPLOYEE_READ },
  { to: '/admin/balances', label: 'HR Balances & Jobs', icon: Scale, permission: PERMISSIONS.BALANCE_ADJUST },
  { to: '/admin/imports', label: 'Bulk Import / Export', icon: FileSpreadsheet, permission: PERMISSIONS.IMPORT_EXPORT_EXECUTE },
  { to: '/reports', label: 'Reports & Analytics', icon: BarChart3, permission: PERMISSIONS.REPORT_READ },
  { to: '/admin/leave-types', label: 'Leave Types', icon: Tags, permission: PERMISSIONS.LEAVE_TYPE_MANAGE },
  { to: '/admin/policies', label: 'Leave Policies', icon: FileText, permission: PERMISSIONS.POLICY_MANAGE },
  { to: '/admin/workflows', label: 'Approval Workflows', icon: GitBranch, permission: PERMISSIONS.POLICY_MANAGE },
  { to: '/admin/calendars', label: 'Calendars & Shifts', icon: CalendarDays, permission: PERMISSIONS.CALENDAR_MANAGE },
  { to: '/admin/structure', label: 'Org Structure', icon: Building2, permission: PERMISSIONS.SETTINGS_MANAGE },
  { to: '/admin/roles', label: 'Roles & RBAC', icon: ShieldCheck, permission: PERMISSIONS.ROLE_MANAGE },
  { to: '/admin/settings', label: 'Settings', icon: Settings, permission: PERMISSIONS.SETTINGS_MANAGE },
  { to: '/admin/audit', label: 'Audit Logs', icon: FileSearch, permission: PERMISSIONS.AUDIT_READ },
  { to: '/profile', label: 'Profile & Security', icon: UserCircle },
];

export function AppShell() {
  const { user, logout, hasPermission } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const visibleItems = NAV_ITEMS.filter((item) => !item.permission || hasPermission(item.permission));
  const currentNav = visibleItems.find((item) =>
    item.to === '/dashboard' ? location.pathname === '/dashboard' : location.pathname.startsWith(item.to),
  );

  const renderLinks = (onSelect?: () => void) => (
    <nav className="flex-1 space-y-1 px-3 py-4">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/dashboard'}
            onClick={onSelect}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed && <span>{item.label}</span>}
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside
        className={clsx(
          'hidden border-r border-slate-200 bg-white md:flex md:flex-col transition-all duration-200',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
          {!collapsed && (
            <Link to="/dashboard" className="flex items-center gap-2 font-bold text-slate-900">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
                EL
              </span>
              <span className="tracking-tight">ELMS</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Toggle sidebar"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderLinks()}

        <div className="border-t border-slate-200 p-3">
          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-bold text-slate-900">ELMS</span>
              <button type="button" onClick={() => setMobileOpen(false)} className="p-1 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderLinks(() => setMobileOpen(false))}
            <div className="border-t border-slate-200 p-3">
              <button
                type="button"
                onClick={() => void logout()}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="text-xs text-slate-500">
                {user?.organization.name} <span className="mx-1">/</span> {currentNav?.label ?? 'Workspace'}
              </div>
              <h1 className="text-sm font-semibold text-slate-900 sm:text-base">
                {currentNav?.label ?? 'ELMS'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {hasPermission(PERMISSIONS.LEAVE_APPLY) && (
              <Link
                to="/leaves/apply"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Apply Leave</span>
              </Link>
            )}
            <NotificationBell />
            <div className="hidden sm:flex items-center gap-1.5">
              {user?.roles.map((r) => (
                <Badge key={r.id} tone="indigo">
                  {r.name}
                </Badge>
              ))}
            </div>
            <Link
              to="/profile"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm hover:bg-slate-50"
            >
              <UserCircle className="h-4 w-4 text-slate-500" />
              <span className="hidden sm:inline font-medium text-slate-700">
                {user?.employeeProfile?.legalName ?? user?.officialEmail}
              </span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
