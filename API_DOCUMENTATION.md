# ELMS REST API Documentation (`/api/v1`)

All endpoints are served under `/api/v1`, validated with Zod, documented with OpenAPI/Swagger (`/api/v1/docs`), and protected by JWT authentication + backend RBAC + `organization_id` tenant isolation.

## 1. Standard Conventions

### Response Envelopes
- **Success**:
  ```json
  {
    "success": true,
    "data": {},
    "meta": { "page": 1, "limit": 20, "total": 145, "totalPages": 8 }
  }
  ```
- **Error**:
  ```json
  {
    "success": false,
    "error": {
      "code": "INSUFFICIENT_BALANCE",
      "message": "Available annual leave balance (2.0 days) is less than requested (4.0 days).",
      "details": {},
      "requestId": "req_01J..."
    }
  }
  ```

### Standard Headers
- `Authorization: Bearer <accessToken>` (or HttpOnly cookie session)
- `X-CSRF-Token: <signedToken>` (required alongside `elms_csrf` cookie on cookie-authenticated state-changing requests such as `POST /auth/refresh`)
- `Idempotency-Key: <uuid>` (required on `POST /leaves`, `POST /approvals/:id/*`, `POST /balances/adjustments`)
- `X-Organization-Id: <uuid>` (optional; only honored for authorized multi-org Super Admins)

### Pagination & Filtering Query Params
`?page=1&limit=20&sortBy=createdAt&sortOrder=desc&search=...`

---

## 2. Endpoint Groups by Module

### Authentication (`/api/v1/auth`)
- `GET /auth/csrf` — Issue signed `elms_csrf` cookie & token for SPA double-submit CSRF protection
- `POST /auth/register` — Optional self-registration (when enabled by org settings)
- `POST /auth/verify-email` — Verify invitation or self-registration token
- `POST /auth/activate` — Activate admin-invited account & set password
- `POST /auth/login` — Login via official email or employee ID + password (returns access token + sets rotating refresh cookie; enforces MFA challenge if enabled)
- `POST /auth/mfa/verify` — Complete TOTP MFA login
- `POST /auth/refresh` — Rotate refresh token (detects reuse and revokes token family)
- `POST /auth/logout` & `POST /auth/logout-all` — Revoke current or all sessions
- `POST /auth/forgot-password` & `POST /auth/reset-password`
- `GET /auth/me` — Current authenticated user, employee profile, roles & resolved permissions
- `GET /auth/sso/:provider/login` & `POST/GET /auth/sso/:provider/callback` — SAML 2.0 / OIDC hooks

### Organizations, Structure & RBAC (`/api/v1/organizations`, `/api/v1/admin/structure`, `/api/v1/roles`)
- `GET/PATCH /organizations/current`, `GET/POST /organizations` (Super Admin when multi-org enabled), `GET/PATCH /organizations/settings`
- `GET/POST/PATCH /admin/structure/departments`, `/admin/structure/designations`, `/admin/structure/locations`, `/admin/structure/employment-types`
- `GET/POST /roles`, `GET /roles/permissions`, `PUT /roles/:id/permissions`, `PUT /roles/users/:id/roles`

### Employees & Lifecycle (`/api/v1/employees`)
- `GET /employees` — Paginated directory (filtered by dept, location, manager, status, employmentType)
- `POST /employees` — Onboard employee + send invitation + initialize prorated balances
- `GET /employees/:id`, `PATCH /employees/:id`
- `POST /employees/:id/transfer` — Effective-dated department/location/manager/policy transfer
- `POST /employees/:id/offboard` — Set last working date, cancel/review future leaves, reassign approvals, calculate settlement, schedule auth deactivation
- `GET /employees/:id/offboard-preview` — Preview future leaves, pending approvals, direct reports, and settlement summary
- `POST /employees/jobs/offboard-deactivate` — Execute scheduled auth deactivation for employees past last working date
- `POST /employees/:id/rehire` — Create new employment record without overwriting prior history
- `GET /employees/:id/history`, `GET /employees/:id/balances`

### Leave Types, Policies & Calendars (`/api/v1/admin/*`, `/api/v1/leave-types`, `/api/v1/calendars`)
- `GET /leave-types` (active org leave types), `GET/POST/PATCH /admin/leave-types`, `PATCH /admin/leave-types/:id/status`, `POST /admin/leave-types/seed-defaults`
- `GET/POST/PATCH /admin/leave-policies`, `GET /admin/leave-policies/:id`, `POST /admin/leave-policies/:id/versions`, `PUT /admin/leave-policies/:id/versions/:versionId` (DRAFT only), `POST /admin/leave-policies/:id/versions/:versionId/activate`, `POST /admin/leave-policies/:id/assign`, `GET /admin/leave-policies/:id/resolve`
- `GET/POST/PATCH /admin/working-calendars`, `POST /admin/working-calendars/:id/assign`
- `GET/POST/PATCH /admin/holiday-calendars`, `POST /admin/holiday-calendars/:id/holidays`, `DELETE /admin/holiday-calendars/:id/holidays/:holidayId`, `POST /admin/holiday-calendars/:id/import`, `POST /admin/holiday-calendars/:id/assign`
- `GET /calendars/holidays` (employee-visible holiday calendar)

### Leave Applications & Calculation (`/api/v1/leaves`)
- `POST /leaves/calculate-preview` — Transparent day-by-day, sandwich, holiday & projected balance breakdown (read-only)
- `POST /leaves` — Create draft or submit leave application (idempotent, atomic reservation + workflow snapshot)
- `GET /leaves` — Scope-filtered list (`SELF` / `TEAM` / `ORG`)
- `GET /leaves/:id` — Full detail, day breakdown, attachments, comments, approval timeline
- `PATCH /leaves/:id` — Update draft
- `POST /leaves/:id/submit` — Submit draft
- `POST /leaves/:id/withdraw` — Withdraw pending request & release reservation
- `POST /leaves/:id/cancel` — Cancel approved future leave directly or route ongoing/past leave (`CANCELLATION_REQUESTED` / `CANCELLATION_PENDING_APPROVAL`) with ledger reversal
- `POST /leaves/:id/modify` — Submit modification request on approved leave (`leave_modification_requests` preserving `original_snapshot_json`)
- `GET /leaves/:id/history`
- `POST /leaves/:id/comments` — Add comment or reply to info request
- `POST /leaves/:id/attachments` & `GET /leaves/:id/attachments/:attachmentId/download` (authorized stream by default, or `?delivery=signed-url` for short-lived private S3 presigned URL when `STORAGE_DRIVER=s3`)

### Approvals, Workflows & Delegations (`/api/v1/admin/workflows`, `/api/v1/approvals`)
- `GET/POST /admin/workflows`, `GET/PATCH /admin/workflows/:id`, `PATCH /admin/workflows/:id/status` — Configure single, sequential, parallel, and conditional workflows with SLA rules
- `GET /approvals/pending` — Pending assignments for actor (including active delegations)
- `GET /approvals/history` — Action history for actor or org-wide (when authorized)
- `GET /approvals/team-overview` — Manager team summary, on-leave today, upcoming absences & balances
- `GET /approvals/approvers` — Active organization approver directory
- `POST /approvals/:assignmentId/approve` (`Idempotency-Key` required)
- `POST /approvals/:assignmentId/reject` (reason + `Idempotency-Key` required)
- `POST /approvals/:assignmentId/request-info` (comment + `Idempotency-Key` required)
- `POST /approvals/:assignmentId/reassign` (HR/Admin controlled reassignment)
- `POST /approvals/jobs/escalate` — Run overdue SLA escalation check (non-auto-approve default)
- `GET /approvals/modifications`, `POST /approvals/modifications/:requestId/approve`, `POST /approvals/modifications/:requestId/reject` — Review pending leave modification requests
- `GET/POST /approvals/delegations`, `PATCH/DELETE /approvals/delegations/:id`

### Balances & Adjustments (`/api/v1/balances`)
- `GET /balances/me`, `GET /balances/employee/:employeeId`, `GET /balances/ledger`, `GET /balances/adjustments`
- `POST /balances/adjustments` — HR/Super Admin adjustment or reversal with mandatory reason
- `POST /balances/jobs/accrual` — Trigger/verify idempotent accrual run (Admin)
- `POST /balances/jobs/year-end` — Trigger carry-forward / expiry preview & execution (Admin)
- `POST /balances/jobs/expiry` — Trigger mid-year carry-forward expiry preview & execution (Admin)
- `GET/POST /balances/encashments`, `POST /balances/encashments/:id/approve`, `POST /balances/encashments/:id/reject`, `GET /balances/encashments/export` — Leave encashment workflow & payroll CSV export

### Dashboard, Calendars, Notifications, Reports, Imports & Audit
- `GET /dashboard/employee` — Employee dashboard summary, balances, recent requests, upcoming leaves & holidays
- `GET /calendars/personal`, `GET /calendars/team`, `GET /calendars/holidays`
- `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`, `GET/PUT /notifications/preferences`, `GET/PUT /notifications/templates/:eventKey`, `GET /notifications/email-logs`
- `GET /reports/personal-statement`, `/reports/utilization`, `/reports/team-utilization`, `/reports/department-summary`, `/reports/absence-trends`, `/reports/pending-approvals`, `/reports/encashment`, `POST /reports/export` (sync/async CSV & PDF), `GET /reports/exports`, `GET /reports/exports/:jobId`, `GET /reports/exports/:jobId/download` (supports `?delivery=signed-url` when `STORAGE_DRIVER=s3`)
- `GET /imports`, `GET /imports/templates/:importType`, `GET /imports/export/employees`, `POST /imports/preview`, `POST /imports/confirm`, `GET /imports/:jobId`, `GET /imports/:jobId/errors`
- `GET /audit-logs` (read-only, permission-restricted)
- `GET/PATCH /admin/settings`
- `GET /health` & `GET /health/ready` (DB + Redis readiness)
