import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PERMISSIONS } from '@elms/shared';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import {
  ActivatePage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from './features/auth/AuthPages';
import { LandingPage } from './features/landing/LandingPage';
import { LoadingSkeleton } from './components/ui/primitives';

const AppShell = lazy(() => import('./components/layout/AppShell').then((m) => ({ default: m.AppShell })));
const ProfileSecurityPage = lazy(() =>
  import('./features/auth/ProfileSecurityPage').then((m) => ({ default: m.ProfileSecurityPage })),
);
const OverviewPage = lazy(() =>
  import('./features/dashboard/OverviewPage').then((m) => ({ default: m.OverviewPage })),
);
const EmployeesPage = lazy(() =>
  import('./features/employees/EmployeesPage').then((m) => ({ default: m.EmployeesPage })),
);
const OrgStructurePage = lazy(() =>
  import('./features/admin/OrgStructurePage').then((m) => ({ default: m.OrgStructurePage })),
);
const RolesPage = lazy(() => import('./features/admin/RolesPage').then((m) => ({ default: m.RolesPage })));
const OrgSettingsPage = lazy(() =>
  import('./features/admin/OrgSettingsPage').then((m) => ({ default: m.OrgSettingsPage })),
);
const AuditLogsPage = lazy(() =>
  import('./features/admin/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })),
);
const LeaveTypesPage = lazy(() =>
  import('./features/admin/LeaveTypesPage').then((m) => ({ default: m.LeaveTypesPage })),
);
const CalendarsPage = lazy(() =>
  import('./features/admin/CalendarsPage').then((m) => ({ default: m.CalendarsPage })),
);
const PoliciesPage = lazy(() => import('./features/admin/PoliciesPage').then((m) => ({ default: m.PoliciesPage })));
const WorkflowsPage = lazy(() =>
  import('./features/admin/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage })),
);
const AdminBalancesPage = lazy(() =>
  import('./features/admin/AdminBalancesPage').then((m) => ({ default: m.AdminBalancesPage })),
);
const BulkImportsPage = lazy(() =>
  import('./features/admin/BulkImportsPage').then((m) => ({ default: m.BulkImportsPage })),
);
const ReportsPage = lazy(() => import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const HolidayViewPage = lazy(() =>
  import('./features/calendars/HolidayViewPage').then((m) => ({ default: m.HolidayViewPage })),
);
const PersonalCalendarPage = lazy(() =>
  import('./features/calendars/PersonalCalendarPage').then((m) => ({ default: m.PersonalCalendarPage })),
);
const NotificationsPage = lazy(() =>
  import('./features/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const ApplyLeavePage = lazy(() =>
  import('./features/leaves/ApplyLeavePage').then((m) => ({ default: m.ApplyLeavePage })),
);
const MyLeavesPage = lazy(() => import('./features/leaves/MyLeavesPage').then((m) => ({ default: m.MyLeavesPage })));
const BalancesPage = lazy(() => import('./features/leaves/BalancesPage').then((m) => ({ default: m.BalancesPage })));
const PendingApprovalsPage = lazy(() =>
  import('./features/approvals/PendingApprovalsPage').then((m) => ({ default: m.PendingApprovalsPage })),
);
const TeamOverviewPage = lazy(() =>
  import('./features/approvals/TeamOverviewPage').then((m) => ({ default: m.TeamOverviewPage })),
);
const TeamCalendarPage = lazy(() =>
  import('./features/approvals/TeamCalendarPage').then((m) => ({ default: m.TeamCalendarPage })),
);
const DelegationsPage = lazy(() =>
  import('./features/approvals/DelegationsPage').then((m) => ({ default: m.DelegationsPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});

function ProtectedRoute({ permission, children }: { permission?: string; children: React.ReactNode }) {
  const { user, isLoading, hasPermission } = useAuth();
  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (permission && !hasPermission(permission)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function RootEntry() {
  const { user } = useAuth();
  if (user) return <Navigate to="/dashboard" replace />;
  return <LandingPage />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<RootEntry />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/activate" element={<ActivatePage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            <Route
              element={
                <ProtectedRoute>
                  <Suspense
                    fallback={
                      <div className="mx-auto max-w-4xl p-8">
                        <LoadingSkeleton rows={6} />
                      </div>
                    }
                  >
                    <AppShell />
                  </Suspense>
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<OverviewPage />} />
              <Route
                path="/leaves/apply"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_APPLY}>
                    <ApplyLeavePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/leaves"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_READ}>
                    <MyLeavesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/balances"
                element={
                  <ProtectedRoute permission={PERMISSIONS.BALANCE_READ}>
                    <BalancesPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/holidays" element={<HolidayViewPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route
                path="/my-calendar"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_READ}>
                    <PersonalCalendarPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_APPROVE}>
                    <TeamOverviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/approvals"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_APPROVE}>
                    <PendingApprovalsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team-calendar"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_READ}>
                    <TeamCalendarPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/delegations"
                element={
                  <ProtectedRoute permission={PERMISSIONS.DELEGATION_MANAGE}>
                    <DelegationsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/profile" element={<ProfileSecurityPage />} />
              <Route
                path="/admin/workflows"
                element={
                  <ProtectedRoute permission={PERMISSIONS.POLICY_MANAGE}>
                    <WorkflowsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/leave-types"
                element={
                  <ProtectedRoute permission={PERMISSIONS.LEAVE_TYPE_MANAGE}>
                    <LeaveTypesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/calendars"
                element={
                  <ProtectedRoute permission={PERMISSIONS.CALENDAR_MANAGE}>
                    <CalendarsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/policies"
                element={
                  <ProtectedRoute permission={PERMISSIONS.POLICY_MANAGE}>
                    <PoliciesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/employees"
                element={
                  <ProtectedRoute permission={PERMISSIONS.EMPLOYEE_READ}>
                    <EmployeesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/balances"
                element={
                  <ProtectedRoute permission={PERMISSIONS.BALANCE_ADJUST}>
                    <AdminBalancesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/imports"
                element={
                  <ProtectedRoute permission={PERMISSIONS.IMPORT_EXPORT_EXECUTE}>
                    <BulkImportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/structure"
                element={
                  <ProtectedRoute permission={PERMISSIONS.SETTINGS_MANAGE}>
                    <OrgStructurePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/roles"
                element={
                  <ProtectedRoute permission={PERMISSIONS.ROLE_MANAGE}>
                    <RolesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/settings"
                element={
                  <ProtectedRoute permission={PERMISSIONS.SETTINGS_MANAGE}>
                    <OrgSettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/audit"
                element={
                  <ProtectedRoute permission={PERMISSIONS.AUDIT_READ}>
                    <AuditLogsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute permission={PERMISSIONS.REPORT_READ}>
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
