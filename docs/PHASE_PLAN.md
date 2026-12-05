# ELMS 8-Phase Implementation Roadmap

Build strictly one phase at a time. Each phase must pass all exit criteria before the next phase begins.

---

## Phase 1 — Foundation: Setup, Database, Auth, RBAC, Org & Employee Core
- **Scope**:
  - Monorepo bootstrap (`apps/api`, `apps/web`, `packages/shared`), `docker-compose.yml` (Postgres, Redis, Mailpit, MinIO), ESLint/Prettier/TSConfig, Zod env validation, Pino logger, OpenAPI/Swagger shell, `/health` & `/health/ready`.
  - Prisma baseline schema for Organization/Identity (`organizations`, `organization_settings`, `users`, `user_sessions`, `login_attempts`, `departments`, `designations`, `locations`, `employment_types`, `employee_profiles`, `reporting_relationships`, `employee_employment_history`, `roles`, `permissions`, `role_permissions`, `user_roles`, `audit_logs`).
  - Auth lifecycle: admin invite/verify/activate, optional self-registration, email/employee-ID login, Argon2id/bcrypt, JWT access + rotating refresh cookies, concurrent-session control, account lockout, forgot/reset password, MFA (TOTP) setup/verify, SAML/OIDC SSO hook interfaces.
  - RBAC middleware (`requirePermission` + tenant/data scope) & initial Admin UI (Org Settings, Org Structure CRUD, Role/Permission editor, Employee Directory & Create/Edit).
  - Dev-only seed script (`1` sample org, `6` departments, Super Admin, HR Admins, Managers, Employees).
- **Exit Criteria**: Migrations + dev seed run cleanly; auth/RBAC/tenant-isolation integration tests pass; login, directory & structure CRUD work end-to-end in UI.

## Phase 2 — Configuration: Leave Types, Policies, Working & Holiday Calendars
- **Scope**:
  - Prisma schema & APIs for `leave_types` (all 16+ dynamic defaults + optional WFH), `working_calendars` & `working_calendar_days`, `holiday_calendars` & `holidays` (including CSV/Excel holiday import), `leave_policies`, `leave_policy_versions`, `leave_policy_leave_types`, `leave_entitlements`, `leave_accrual_rules`, `leave_carry_forward_rules`, `leave_encashment_rules`, `employee_leave_policies`.
  - Admin UI for Leave Types, Working Calendars (Mon–Fri, Mon–Sat, custom, rotating shifts), Holiday Calendars, Policy Builder (versioned effective dates, eligibility, accrual/proration/sandwich/carry-forward/encashment config), and Policy Assignment.
- **Exit Criteria**: Admin can configure dynamic types, calendars, and versioned policies in UI; unit/integration tests verify policy versioning, effective dates, and deactivation without history loss.

## Phase 3 — Leave Engine: Ledger, Accrual, Calculation, Validation & Application
- **Scope**:
  - Build independent **Leave Calculation Engine** (`workingDays`, weekends, holidays, half-day, hourly + DST, sandwich rules, proration) and **Balance Ledger Engine** (`leave_balance_accounts`, append-only `leave_balance_transactions`, locking, idempotency, `RESERVE_ON_SUBMIT` vs `DEDUCT_ON_APPROVAL`, accrual job).
  - Schema & APIs for `leave_applications`, `leave_application_days`, `leave_attachments` (secure private upload/download), `leave_application_history`, `POST /leaves/calculate-preview`, `POST /leaves` (transactional + idempotent).
  - Employee "Apply Leave" UI with live backend calculation breakdown & attachment upload.
- **Exit Criteria**: Unit tests cover all calculation/proration/sandwich/DST rules; concurrency tests pass for simultaneous balance contention and duplicate `Idempotency-Key`; employee can preview & submit leave.

## Phase 4 — Approval Engine: Workflows, Manager Dashboard, Delegation & Escalation
- **Scope**:
  - Build independent **Approval Workflow Engine** (`approval_workflows`, `approval_workflow_steps`, `approval_assignments`, `approval_actions`, `approval_delegations`, `approval_escalations`).
  - Workflow configuration UI (single, sequential multi-level, parallel, conditional routing by leave type/group/location/duration).
  - Workflow snapshot on leave submission; state machine enforcement; self-approval & circular routing prevention; approve/reject-with-reason/request-info; delegation; BullMQ SLA reminders & escalation (non-auto-approve default); controlled HR reassignment on approver deactivation.
  - Manager Dashboard, Pending Approvals queue, Team Calendar & Team Overview UI.
- **Exit Criteria**: Concurrency test proves competing approver gets `409 Conflict`; SLA/delegation/self-approval tests pass; Manager UI approves/rejects and updates ledger atomically.

## Phase 5 — Employee Experience: Dashboard, History, Cancellation, Modification & Notifications
- **Scope**:
  - Build independent **Notification Engine** (`notification_templates`, `notifications`, `email_logs`, `notification_preferences`, BullMQ `notifications.email` worker with retries, backoff, deduplication; SMTP/SES config).
  - Employee Dashboard (real backend summary cards, balance charts via Recharts, recent requests, upcoming holidays, monthly calendar).
  - Leave History & Calendar (personal + permission-scoped team calendar hiding sensitive reasons/attachments).
  - Withdrawal, Cancellation (`CANCELLATION_REQUESTED` / `CANCELLED` + ledger reversal), and Modification Requests (`leave_modification_requests` preserving original snapshot).
  - Notification Bell, Notification Center, and Preferences UI (mandatory security/approval alerts locked on).
- **Exit Criteria**: Email failure does not roll back committed leave; cancellation reverses ledger accurately; E2E flow (Apply -> Approve -> Notify -> Cancel -> Reversal) passes.

## Phase 6 — HR Administration: Adjustments, Onboarding, Offboarding & Bulk Imports
- **Scope**:
  - HR Balance Adjustments & Reversals (`leave_adjustments` + mandatory reason + audit trail), manual/scheduled Accrual, Carry-Forward & Expiry, and Encashment approval + payroll export.
  - Full Employee Lifecycle UI & APIs: Onboarding (invite + prorated entitlement init), Transfers (effective-dated `employee_employment_history`), Offboarding (last working date, future leave review/cancel, approval reassignment, settlement calculation, scheduled auth deactivation), and Rehire (new employment record preserving prior history).
  - Bulk CSV/Excel Import & Export (`import_jobs`, `import_errors`): upload -> validate -> preview -> duplicate detection -> row-level error report -> confirm valid rows -> downloadable error CSV.
- **Exit Criteria**: Lifecycle & import integration tests pass; offboarding blocks post-LWD leave and preserves history on rehire; bulk import handles partial valid/invalid rows cleanly.

## Phase 7 — Reporting & Analytics
- **Scope**:
  - Permission-scoped Reporting APIs & UI (`Employee`: personal statements & balance/consumption; `Manager`: team utilization, overlapping/upcoming absences; `HR/Finance`: org & dept utilization, monthly/annual trends, paid vs unpaid, pending/rejected, entitlement/carry-forward/expiry/encashment).
  - Async/sync CSV and PDF export generation (`export_jobs`) using consistent ledger definitions and restricted sensitive field visibility.
- **Exit Criteria**: Report numbers reconcile 100% with ledger totals; CSV/PDF exports respect RBAC & tenant scope; Recharts dashboards render real backend aggregates with zero placeholders.

## Phase 8 — Production Readiness: Security, Automated Tests, Performance & Deployment
- **Scope**:
  - Full security audit: CSRF, rate limits, secure headers, upload magic-byte validation, private S3 signed links, secrets hygiene, audit log immutability check.
  - Complete Section 20 edge-case test suite + Playwright E2E suite + k6/concurrency stress tests + query/index audit (N+1 elimination, connection pooling).
  - Production Dockerfiles, Nginx config, CI pipeline, backup/restore verification, and final review of all 8 root `.md` docs (`README`, `ARCHITECTURE`, `DATABASE_SCHEMA`, `API_DOCUMENTATION`, `BUSINESS_RULES`, `DEPLOYMENT`, `ENVIRONMENT_VARIABLES`, `TESTING`).
- **Exit Criteria**: All test suites pass with zero skipped assertions; Docker production build & health checks succeed; deployment & rollback docs verified.
