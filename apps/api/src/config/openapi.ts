export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'ELMS REST API',
    version: '1.0.0',
    description: 'Enterprise Leave Management System (ELMS) REST API v1',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: { summary: 'Liveness probe', responses: { '200': { description: 'OK' } } },
    },
    '/health/ready': {
      get: { summary: 'Readiness probe (DB & Redis)', responses: { '200': { description: 'Ready' } } },
    },
    '/auth/login': {
      post: { summary: 'Login with email or employee ID and password', responses: { '200': { description: 'Authenticated' } } },
    },
    '/auth/refresh': {
      post: { summary: 'Rotate refresh token', responses: { '200': { description: 'Token rotated' } } },
    },
    '/auth/me': {
      get: { summary: 'Current user profile and permissions', responses: { '200': { description: 'Profile' } } },
    },
    '/organizations/current': {
      get: { summary: 'Get active organization and settings', responses: { '200': { description: 'Organization' } } },
    },
    '/employees': {
      get: { summary: 'Paginated employee directory', responses: { '200': { description: 'Employees list' } } },
      post: { summary: 'Create employee and send invite', responses: { '201': { description: 'Employee created' } } },
    },
    '/roles': {
      get: { summary: 'List organization roles', responses: { '200': { description: 'Roles' } } },
    },
    '/audit-logs': {
      get: { summary: 'Query immutable audit logs', responses: { '200': { description: 'Audit logs' } } },
    },
    '/admin/leave-types': {
      get: { summary: 'List leave types', responses: { '200': { description: 'Leave types' } } },
      post: { summary: 'Create leave type', responses: { '201': { description: 'Created' } } },
    },
    '/admin/working-calendars': {
      get: { summary: 'List working calendars', responses: { '200': { description: 'Working calendars' } } },
      post: { summary: 'Create working calendar', responses: { '201': { description: 'Created' } } },
    },
    '/admin/holiday-calendars': {
      get: { summary: 'List holiday calendars', responses: { '200': { description: 'Holiday calendars' } } },
      post: { summary: 'Create holiday calendar', responses: { '201': { description: 'Created' } } },
    },
    '/admin/leave-policies': {
      get: { summary: 'List leave policies', responses: { '200': { description: 'Leave policies' } } },
      post: { summary: 'Create leave policy', responses: { '201': { description: 'Created' } } },
    },
    '/leaves/calculate-preview': {
      post: { summary: 'Preview leave calculation breakdown and projected balance', responses: { '200': { description: 'Calculation breakdown' } } },
    },
    '/leaves': {
      get: { summary: 'List leave applications within RBAC scope', responses: { '200': { description: 'Leave applications' } } },
      post: { summary: 'Create draft or submit leave application (Idempotency-Key required)', responses: { '201': { description: 'Leave application created' } } },
    },
    '/leaves/{id}': {
      get: { summary: 'Get leave application detail and day breakdown', responses: { '200': { description: 'Leave detail' } } },
      patch: { summary: 'Update draft leave application', responses: { '200': { description: 'Draft updated' } } },
    },
    '/leaves/{id}/submit': {
      post: { summary: 'Submit draft leave application (Idempotency-Key required)', responses: { '200': { description: 'Submitted' } } },
    },
    '/leaves/{id}/withdraw': {
      post: { summary: 'Withdraw pending leave application and release reservation', responses: { '200': { description: 'Withdrawn' } } },
    },
    '/leaves/{id}/cancel': {
      post: { summary: 'Cancel approved leave (direct before start or routed for approval) with ledger reversal', responses: { '200': { description: 'Cancelled or cancellation requested' } } },
    },
    '/leaves/{id}/modify': {
      post: { summary: 'Submit modification request on approved leave preserving original snapshot', responses: { '201': { description: 'Modification requested' } } },
    },
    '/leaves/{id}/attachments': {
      post: { summary: 'Upload private supporting attachment', responses: { '201': { description: 'Uploaded' } } },
    },
    '/dashboard/employee': {
      get: { summary: 'Employee dashboard summary, balances, recent requests, and upcoming holidays', responses: { '200': { description: 'Dashboard data' } } },
    },
    '/calendars/personal': {
      get: { summary: 'Personal monthly leave, work schedule, and holiday calendar', responses: { '200': { description: 'Personal calendar' } } },
    },
    '/notifications': {
      get: { summary: 'Paginated in-app notifications', responses: { '200': { description: 'Notifications' } } },
    },
    '/notifications/unread-count': {
      get: { summary: 'Unread notification count', responses: { '200': { description: 'Unread count' } } },
    },
    '/notifications/{id}/read': {
      patch: { summary: 'Mark notification as read', responses: { '200': { description: 'Marked read' } } },
    },
    '/notifications/read-all': {
      post: { summary: 'Mark all notifications as read', responses: { '200': { description: 'Marked all read' } } },
    },
    '/notifications/preferences': {
      get: { summary: 'Get user notification channel preferences', responses: { '200': { description: 'Preferences' } } },
      put: { summary: 'Update optional notification preferences (mandatory alerts locked on)', responses: { '200': { description: 'Updated' } } },
    },
    '/notifications/email-logs': {
      get: { summary: 'Admin view of queued/sent/failed email delivery logs', responses: { '200': { description: 'Email logs' } } },
    },
    '/balances/me': {
      get: { summary: 'Get authenticated employee leave balances', responses: { '200': { description: 'Balances' } } },
    },
    '/balances/ledger': {
      get: { summary: 'Paginated append-only balance ledger transactions', responses: { '200': { description: 'Ledger transactions' } } },
    },
    '/balances/jobs/accrual': {
      post: { summary: 'Trigger idempotent accrual job run', responses: { '200': { description: 'Job summary' } } },
    },
    '/admin/workflows': {
      get: { summary: 'List approval workflows', responses: { '200': { description: 'Workflows' } } },
      post: { summary: 'Create approval workflow', responses: { '201': { description: 'Created' } } },
    },
    '/approvals/pending': {
      get: { summary: 'List pending approval assignments', responses: { '200': { description: 'Pending approvals' } } },
    },
    '/approvals/{assignmentId}/approve': {
      post: { summary: 'Approve assignment atomically (Idempotency-Key required)', responses: { '200': { description: 'Approved' } } },
    },
    '/approvals/{assignmentId}/reject': {
      post: { summary: 'Reject assignment with reason (Idempotency-Key required)', responses: { '200': { description: 'Rejected' } } },
    },
    '/approvals/{assignmentId}/request-info': {
      post: { summary: 'Request information from applicant', responses: { '200': { description: 'Info requested' } } },
    },
    '/approvals/{assignmentId}/reassign': {
      post: { summary: 'HR/Admin reassign pending approval', responses: { '200': { description: 'Reassigned' } } },
    },
    '/approvals/delegations': {
      get: { summary: 'List approval delegations', responses: { '200': { description: 'Delegations' } } },
      post: { summary: 'Create approval delegation', responses: { '201': { description: 'Created' } } },
    },
    '/approvals/team-overview': {
      get: { summary: 'Manager team overview and balances', responses: { '200': { description: 'Team overview' } } },
    },
    '/calendars/team': {
      get: { summary: 'Permission-scoped team leave calendar', responses: { '200': { description: 'Team calendar' } } },
    },
    '/balances/adjustments': {
      get: { summary: 'List HR balance adjustments', responses: { '200': { description: 'Adjustments list' } } },
      post: { summary: 'Create HR balance adjustment or reversal (Idempotency-Key required)', responses: { '201': { description: 'Adjustment posted' } } },
    },
    '/balances/jobs/year-end': {
      post: { summary: 'Preview or execute year-end carry-forward and expiry job', responses: { '200': { description: 'Year-end job result' } } },
    },
    '/balances/jobs/expiry': {
      post: { summary: 'Preview or execute carry-forward expiry job', responses: { '200': { description: 'Expiry job result' } } },
    },
    '/balances/encashments': {
      get: { summary: 'List leave encashment requests', responses: { '200': { description: 'Encashments' } } },
      post: { summary: 'Create leave encashment request', responses: { '201': { description: 'Created' } } },
    },
    '/balances/encashments/{id}/approve': {
      post: { summary: 'Approve leave encashment (Idempotency-Key required)', responses: { '200': { description: 'Approved' } } },
    },
    '/balances/encashments/{id}/reject': {
      post: { summary: 'Reject leave encashment with reason', responses: { '200': { description: 'Rejected' } } },
    },
    '/balances/encashments/export': {
      get: { summary: 'Export approved encashments for payroll (CSV)', responses: { '200': { description: 'CSV export' } } },
    },
    '/employees/{id}/transfer': {
      post: { summary: 'Effective-dated employee transfer', responses: { '200': { description: 'Transferred' } } },
    },
    '/employees/{id}/offboard-preview': {
      get: { summary: 'Preview offboarding impact (leaves, approvals, direct reports, settlement)', responses: { '200': { description: 'Preview' } } },
    },
    '/employees/{id}/offboard': {
      post: { summary: 'Offboard employee, cancel future leaves, reassign approvals, calculate settlement', responses: { '200': { description: 'Offboarded' } } },
    },
    '/employees/{id}/rehire': {
      post: { summary: 'Rehire offboarded employee preserving prior history', responses: { '200': { description: 'Rehired' } } },
    },
    '/employees/{id}/balances': {
      get: { summary: 'Get employee leave balances', responses: { '200': { description: 'Balances' } } },
    },
    '/imports/preview': {
      post: { summary: 'Upload and validate CSV/XLSX import file', responses: { '201': { description: 'Import job previewed' } } },
    },
    '/imports/confirm': {
      post: { summary: 'Commit valid rows from previewed import job', responses: { '200': { description: 'Import job confirmed' } } },
    },
    '/imports/{jobId}': {
      get: { summary: 'Get import job status and errors', responses: { '200': { description: 'Import job detail' } } },
    },
    '/imports/{jobId}/errors': {
      get: { summary: 'Get row-level import errors (JSON or CSV)', responses: { '200': { description: 'Import errors' } } },
    },
    '/reports/personal-statement': {
      get: { summary: 'Personal leave & balance statement reconciled with ledger', responses: { '200': { description: 'Personal statement' } } },
    },
    '/reports/utilization': {
      get: { summary: 'Permission-scoped leave balance and utilization report', responses: { '200': { description: 'Utilization report' } } },
    },
    '/reports/team-utilization': {
      get: { summary: 'Manager/HR team utilization and overlapping absence detector', responses: { '200': { description: 'Team utilization' } } },
    },
    '/reports/department-summary': {
      get: { summary: 'Department-level leave utilization and status breakdown', responses: { '200': { description: 'Department summary' } } },
    },
    '/reports/absence-trends': {
      get: { summary: 'Monthly and annual absence trends (paid, unpaid, WFH)', responses: { '200': { description: 'Absence trends' } } },
    },
    '/reports/pending-approvals': {
      get: { summary: 'Pending approvals and SLA overdue bottleneck report', responses: { '200': { description: 'Pending approvals report' } } },
    },
    '/reports/encashment': {
      get: { summary: 'Entitlement, carry-forward, expiry, and encashment report', responses: { '200': { description: 'Encashment report' } } },
    },
    '/reports/export': {
      post: { summary: 'Generate sync or async CSV/PDF report export job', responses: { '201': { description: 'Export job created' } } },
    },
    '/reports/exports': {
      get: { summary: 'List report export jobs', responses: { '200': { description: 'Export jobs' } } },
    },
    '/reports/exports/{jobId}/download': {
      get: { summary: 'Download completed CSV or PDF report export', responses: { '200': { description: 'File stream' } } },
    },
  },
};
