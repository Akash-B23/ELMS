import React from 'react';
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
import { ProfileSecurityPage } from './features/auth/ProfileSecurityPage';
import { OverviewPage } from './features/dashboard/OverviewPage';
import { EmployeesPage } from './features/employees/EmployeesPage';
import { OrgStructurePage } from './features/admin/OrgStructurePage';
import { RolesPage } from './features/admin/RolesPage';
import { OrgSettingsPage } from './features/admin/OrgSettingsPage';
import { AuditLogsPage } from './features/admin/AuditLogsPage';
import { LeaveTypesPage } from './features/admin/LeaveTypesPage';
import { CalendarsPage } from './features/admin/CalendarsPage';
import { PoliciesPage } from './features/admin/PoliciesPage';
import { WorkflowsPage } from './features/admin/WorkflowsPage';
import { AdminBalancesPage } from './features/admin/AdminBalancesPage';
import { BulkImportsPage } from './features/admin/BulkImportsPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { HolidayViewPage } from './features/calendars/HolidayViewPage';
import { PersonalCalendarPage } from './features/calendars/PersonalCalendarPage';
import { NotificationsPage } from './features/notifications/NotificationsPage';
import { ApplyLeavePage } from './features/leaves/ApplyLeavePage';
import { MyLeavesPage } from './features/leaves/MyLeavesPage';
import { BalancesPage } from './features/leaves/BalancesPage';
import { PendingApprovalsPage } from './features/approvals/PendingApprovalsPage';
import { TeamOverviewPage } from './features/approvals/TeamOverviewPage';
import { TeamCalendarPage } from './features/approvals/TeamCalendarPage';
import { DelegationsPage } from './features/approvals/DelegationsPage';
import { AppShell } from './components/layout/AppShell';
import { LoadingSkeleton } from './components/ui/primitives';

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
  if (permission && !hasPermission(permission)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/activate" element={<ActivatePage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<OverviewPage />} />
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
