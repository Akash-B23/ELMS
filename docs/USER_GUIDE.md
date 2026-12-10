# Enterprise Leave Management System (ELMS) — User & Developer Guide

> **Document Scope**: This guide documents the actual implementation in this repository (`apps/web`, `apps/api`, `packages/shared`, `apps/api/prisma/schema.prisma`, `apps/api/prisma/seed.ts`, and `docker-compose.yml`). Any item that could not be verified dynamically in a live environment is explicitly marked **`NOT VERIFIED`** and listed at the end.

---

## 1. Overview

**Audience**: All users (HR Administrators, Managers, Employees, and Developers)

The **Enterprise Leave Management System (ELMS)** is a multi-tenant, policy-driven web application for managing employee time off, work-from-home (WFH) requests, leave balances, and approval workflows. Built with React, TypeScript, Node.js, Express, PostgreSQL, and Redis/BullMQ, it serves **Employees** (applying for leave with live working-day and balance previews, viewing calendars, managing cancellations/modifications, and tracking balances), **Managers** (reviewing team availability, approving/rejecting/requesting clarification on leave, and delegating approval authority), **HR Administrators** (configuring leave types, versioned policies, working/holiday calendars, employee onboarding/transfers/offboarding/rehiring, manual balance adjustments, encashments, bulk CSV/XLSX imports, and ledger-reconciled reports), and **Super Administrators** (managing organization settings, RBAC roles/permissions, multi-organization contexts, and immutable audit logs).

---

## 2. Tech Stack

**Audience**: Developer

All technologies and versions below are taken directly from `package.json`, `apps/api/package.json`, `apps/web/package.json`, `packages/shared/package.json`, and `docker-compose.yml`.

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Monorepo & Package Manager** | pnpm `10.24.0`, TypeScript `^5.7.3` | Workspace management (`apps/*`, `packages/*`) and strict type checking |
| **Frontend Core** | React `^19.1.0`, React DOM `^19.1.0`, Vite `7.3.8` (`@vitejs/plugin-react` `^4.3.4`, `@tailwindcss/vite` `^4.1.3`) | Single-page application (SPA) and dev/production bundler |
| **Frontend Routing & Data** | React Router DOM `^7.4.1`, TanStack React Query `^5.71.10` | Role-gated client routes, caching, and API query invalidation |
| **Frontend Forms & Validation** | React Hook Form `^7.55.0`, `@hookform/resolvers` `^4.1.3`, Zod `^3.24.2` | Schema-backed form validation |
| **Frontend UI & Charts** | Tailwind CSS `^4.1.3`, Lucide React `^0.487.0`, Recharts `^3.11.3`, `clsx`, `tailwind-merge`, `class-variance-authority` | Styling, enterprise UI primitives, icons, and analytics charts |
| **Backend Runtime & HTTP** | Node.js, Express `^5.1.0`, `tsx` `^4.19.3` | REST API under `/api/v1` and TypeScript execution |
| **Backend Validation & Docs** | Zod `^3.24.2`, `swagger-ui-express` `^5.0.1` | Environment & request validation, Swagger UI at `/api/v1/docs` |
| **Database & ORM** | PostgreSQL `16-alpine` (Docker), Prisma `^6.6.0` (`@prisma/client`) | Relational persistence, UUID PKs, migrations, `FOR UPDATE` row locks, DB triggers |
| **Queue & Cache** | Redis `7-alpine` (Docker), `ioredis` `^5.6.0`, BullMQ `^6.7.12` | Background email delivery, SLA escalation checks, async report exports |
| **Security & Auth** | `argon2` `^0.41.1`, `jsonwebtoken` `^9.0.2`, `otplib` `^12.0.1`, `qrcode` `^1.5.4`, `helmet` `^8.1.0`, `cors` `^2.8.5`, `cookie-parser` `^1.4.7`, `express-rate-limit` `^7.5.0` | Argon2id password hashing, JWT + rotating refresh cookies, TOTP MFA, CSRF, security headers, rate limiting |
| **File Handling & Exports** | `multer` `^2.5.0`, `@aws-sdk/client-s3` `^3.1186.0`, `@aws-sdk/s3-request-presigner`, `exceljs` `^4.4.0`, `pdfkit` `^0.21.0` | Private attachment uploads (local or S3/MinIO), CSV/XLSX bulk import/export, PDF report generation |
| **Email & Logging** | `nodemailer` `^10.6.4`, `pino` `^9.6.0`, `pino-http` `^10.4.0` | SMTP email delivery (Mailpit in dev, SES/SMTP in prod) and structured JSON logging |
| **Shared Contracts** | `@elms/shared` (`workspace:*`, Zod `^3.24.2`) | Shared permission keys, enums, error codes, and validation schemas |
| **Testing** | Vitest `^3.1.1`, Supertest `^7.1.0`, Playwright `^1.65.2` | Unit, integration, concurrency, and browser E2E tests |
| **Dev Infrastructure** | Docker Compose (`postgres`, `redis`, `mailpit`, `minio`), Nginx (`nginx/nginx.conf`) | Local backing services and production reverse proxy |

---

## 3. Getting Started (From a Fresh Clone)

**Audience**: Developer

### Prerequisites

- **Node.js**: v22 recommended (`@types/node` `^22.14.0`; verified locally with `v22.23.5`)
- **pnpm**: `10.24.0` (declared in root `package.json` `packageManager`)
- **Docker & Docker Compose**: Docker Desktop / Docker Engine (verified CLI `28.1.1`) for PostgreSQL 16, Redis 7, Mailpit, and MinIO

> **Windows PowerShell Note**: If `pnpm.ps1` is blocked by execution policy, run `pnpm.cmd` instead of `pnpm`.

### Step-by-Step Local Setup

1. **Install dependencies**:
   ```bash
   pnpm install
   ```

2. **Create local `.env` files** (there is no root `.env.example`; copy the API and Web templates):
   - **macOS / Linux (bash)**:
     ```bash
     cp apps/api/.env.example apps/api/.env
     cp apps/web/.env.example apps/web/.env
     ```
   - **Windows (PowerShell)**:
     ```powershell
     Copy-Item apps/api/.env.example apps/api/.env
     Copy-Item apps/web/.env.example apps/web/.env
     ```

3. **Start Docker infrastructure services** (`postgres`, `redis`, `mailpit`, `minio`):
   ```bash
   docker compose up -d
   ```

4. **Generate Prisma client, run database migrations, and seed development data**:
   ```bash
   pnpm db:generate
   pnpm db:migrate
   pnpm db:seed
   ```

5. **Start both the API and Web development servers**:
   ```bash
   pnpm dev
   ```
   *(Or start individually in separate terminals via `pnpm dev:api` and `pnpm dev:web`.)*

### Service URLs and Ports (Verified from Config)

| Service | URL / Address | Port | Verified Source |
| --- | --- | --- | --- |
| **Web App (React + Vite)** | `http://localhost:5173` | `5173` | `apps/web/vite.config.ts`, `apps/api/.env.example` (`APP_URL`) |
| **REST API Base (`/api/v1`)** | `http://localhost:4000/api/v1` | `4000` | `apps/api/.env.example` (`PORT`, `API_URL`), `apps/web/.env.example` |
| **API Docs (Swagger UI)** | `http://localhost:4000/api/v1/docs` | `4000` | `apps/api/src/app.ts` (enabled when `NODE_ENV !== 'production'` or `ENABLE_SWAGGER=true`) |
| **Mailpit Web Inbox (Dev Email)** | `http://localhost:8025` | `8025` | `docker-compose.yml` (`8025:8025`) |
| **Mailpit SMTP Sink** | `localhost:1025` | `1025` | `docker-compose.yml` (`1025:1025`), `apps/api/.env.example` (`SMTP_HOST`, `SMTP_PORT`) |
| **MinIO Console (Dev S3 UI)** | `http://localhost:9001` | `9001` | `docker-compose.yml` (`--console-address ":9001"`, `9001:9001`) |
| **MinIO S3 API Endpoint** | `http://localhost:9000` | `9000` | `docker-compose.yml` (`9000:9000`), `apps/api/.env.example` (`S3_ENDPOINT`) |
| **PostgreSQL (Dev Container)** | `127.0.0.1:55432` | `55432` | `docker-compose.yml` (`55432:5432`), `apps/api/.env.example` (`DATABASE_URL`) |
| **Redis (Dev Container)** | `localhost:6379` | `6379` | `docker-compose.yml` (`6379:6379`), `apps/api/.env.example` (`REDIS_URL`) |

> **MinIO Dev Credentials**: Default root credentials in `docker-compose.yml` and `apps/api/.env.example` are `elmsminio` / `elmsminio123`. By default in `apps/api/.env.example`, `STORAGE_DRIVER=local` stores uploads in `apps/api/uploads`; switch `STORAGE_DRIVER=s3` to use MinIO or S3.

### Confirming It Works

1. **Liveness check**:
   ```bash
   curl http://localhost:4000/api/v1/health
   ```
   Expected response (`200 OK` from `apps/api/src/modules/health/health.routes.ts`):
   ```json
   {
     "success": true,
     "data": {
       "status": "ok",
       "service": "elms-api",
       "timestamp": "2026-12-10T09:00:00.000Z"
     }
   }
   ```

2. **Readiness check (Database & Redis)**:
   ```bash
   curl http://localhost:4000/api/v1/health/ready
   ```
   Expected response (`200 OK` when both PostgreSQL and Redis are reachable; `503` if degraded):
   ```json
   {
     "success": true,
     "data": {
       "status": "ready",
       "checks": {
         "database": "up",
         "redis": "up"
       }
     }
   }
   ```

3. Open `http://localhost:5173` in your browser to confirm the **Sign in to ELMS** page loads.

---

## 4. Demo Accounts (DEVELOPMENT ONLY)

**Audience**: Non-developer HR Admin

> **SECURITY WARNING — LOCAL DEVELOPMENT ONLY**:
> **These development seed credentials exist strictly for local `development` or isolated demo environments (`ALLOW_DEV_SEED=true` and `NODE_ENV !== 'production'`). They must NEVER be seeded, enabled, or used in production.** In production, use `pnpm --filter @elms/api db:bootstrap:prod` (`apps/api/prisma/bootstrap-prod.ts`), which explicitly rejects `@acme.local` emails and the `ElmsDev@2026!` password.

The development seed (`apps/api/prisma/seed.ts`) creates the organization **Acme Enterprise Corp** (slug: `acme-enterprise`, code: `ACME`, timezone: `America/New_York`) and **5 seeded user accounts**. All 5 accounts share the same development password and can sign in using **either** their **Official Email** or **Employee ID**.

| Role(s) Assigned | Name | Login Email | Employee ID | Password | Department & Reports To | What This Account Can Do |
| --- | --- | --- | --- | --- | --- | --- |
| **Super Administrator** (`SUPER_ADMIN`) | Alex Morgan | `superadmin@acme.local` | `EMP-0001` | `ElmsDev@2026!` | Operations (`OPS`) · No manager (routes to HR Admin) | Full organization, security settings, RBAC role/permission editor, audit logs, approval override/reassignment, leave configuration, HR administration, reports, and own leave self-service. |
| **HR Administrator** (`HR_ADMIN`) + **Employee** (`EMPLOYEE`) | Priya Nair | `hradmin@acme.local` | `EMP-0002` | `ElmsDev@2026!` | Human Resources (`HR`) · No manager (routes across org) | Employee onboarding/transfer/offboarding/rehire, leave types, policies, calendars, HR balance adjustments/jobs, encashment approvals, bulk CSV/XLSX imports, org-wide approvals & reports, plus own self-service. |
| **Manager / Approver** (`MANAGER`) + **Employee** (`EMPLOYEE`) | Marcus Chen | `manager@acme.local` | `EMP-0003` | `ElmsDev@2026!` | Engineering (`ENG`) · Reports to `EMP-0001` (Alex Morgan) | Team overview, pending approvals for direct reports (`EMP-0004`), team calendar, approval delegations, team reports, plus own leave self-service (including viewing own sensitive reasons). |
| **Employee** (`EMPLOYEE`) | Sofia Patel | `employee@acme.local` | `EMP-0004` | `ElmsDev@2026!` | Engineering (`ENG`) · Reports to `EMP-0003` (Marcus Chen) | Standard self-service: view overview, apply/withdraw/cancel/modify own leave, view personal calendar, balances/ledger, holiday calendar, notifications, personal reports, and security/MFA settings. |
| **Employee** (`EMPLOYEE`, Probation) | Liam OConnor | `finance.employee@acme.local` | `EMP-0005` | `ElmsDev@2026!` | Finance (`FIN`) · No manager (routes to HR Admin) | Same self-service permissions as `EMP-0004`, with employment status `PROBATION`: eligible for `CASUAL` (8d), `SICK` (10d), `WFH` (24d), and `UNPAID` (0d), and blocked from `ANNUAL` leave (`probationEligible: false`). |

### Development Email Inbox (Mailpit) & Account Activation

In local development (`SMTP_HOST=localhost`, `SMTP_PORT=1025`), invitation and leave notification emails are captured in **Mailpit**:
- **Mailpit Web Inbox URL**: `http://localhost:8025`

#### How to Activate an Invited Employee Account

1. Sign in as **HR Admin** (`hradmin@acme.local`) or **Super Admin** (`superadmin@acme.local`).
2. Go to **Employees** in the left navigation and click **Onboard Employee**.
3. Fill in the employee's details (Employee ID, Legal Name, Official Email, Joining Date, Department, Designation, Location, Employment Type, Country, Timezone) and click **Onboard & Invite**.
4. In development, ELMS displays a green banner containing the `Dev activation token` **and** dispatches an email (`[ELMS] ... Welcome to ELMS — Activate Your Account`) containing the activation link (`http://localhost:5173/activate?token=...`) to **Mailpit** (`http://localhost:8025`).
5. Open the link from Mailpit—or go to `http://localhost:5173/login`, click **Activate invite**, and paste the token.
6. Enter a new password meeting the organization password policy (default: at least 10 characters with uppercase, lowercase, digit, and special character) and click **Activate Account**.
7. Click **Go to Sign In** and sign in with the new employee's email (or Employee ID) and password.

> **Password Reset Note**: Clicking **Forgot password?** on `/login` opens `/forgot-password` and generates a reset token (`devResetToken` displayed on screen in non-production environments), which you enter on `/reset-password`. In the current codebase (`apps/api/src/modules/auth/auth.service.ts`), `requestPasswordReset` does **not** send an email to Mailpit (see Section 15).

---

## 5. Roles and Permissions

**Audience**: Non-developer HR Admin

ELMS enforces all permissions on the Express API (`requirePermission` + data scope) and mirrors them in the sidebar menu. Data scopes control **whose records** a user can access:
- **ORG** (`ORGANIZATION`): Entire organization
- **LOC** (`LOCATION`) / **DEPT** (`DEPARTMENT`): Only assigned location or department (supported by custom roles)
- **TEAM** (`TEAM`): Direct/secondary reports (and self)
- **SELF** (`SELF`): Only the user's own records
- **—**: Denied

### RBAC Permission Matrix

Derived directly from `apps/api/prisma/rbac-catalog.ts` (`PERMISSION_CATALOG` and `SYSTEM_ROLE_DEFINITIONS`). Custom roles can also be created on **Roles & RBAC** (`Super Admin` only) with any combination of these 21 permissions and scopes.

| Permission Code | Feature / Action | Super Admin | HR Admin | Manager | Employee |
| --- | --- | :---: | :---: | :---: | :---: |
| `org:manage` | Manage organization metadata & multi-org list | ORG | — | — | — |
| `settings:manage` | Manage Org Settings, Org Structure, Email Logs & Templates | ORG | ORG | — | — |
| `role:manage` | View/create custom roles & edit role permissions | ORG | — | — | — |
| `employee:read` | View Employee Directory & employment history | ORG | ORG | TEAM | SELF |
| `employee:write` | Onboard & edit employee profiles (or own contact fields) | ORG | ORG | — | SELF |
| `employee:lifecycle` | Transfer, offboard, rehire & run due deactivations | ORG | ORG | — | — |
| `leave_type:manage` | Create, edit, seed & toggle leave types | ORG | ORG | — | — |
| `policy:manage` | Manage leave policies/versions, workflows & manual accrual | ORG | ORG | — | — |
| `calendar:manage` | Manage working schedules & holiday calendars | ORG | ORG | — | — |
| `leave:apply` | Apply, save draft, submit, withdraw, cancel & modify own leave | SELF | SELF | SELF | SELF |
| `leave:read` | View leave applications & personal/team calendars | ORG | ORG | TEAM | SELF |
| `leave:read_sensitive_reason` | View unmasked leave reasons & attachments | ORG | ORG | — *(SELF if also Employee)* | SELF |
| `leave:approve` | Approve, reject, request info & view Team Overview | ORG | ORG | TEAM | — |
| `leave:reassign_approval` | Reassign pending approvals & trigger SLA escalation check | ORG | ORG | — | — |
| `delegation:manage` | Create & revoke approval delegations | ORG | — | SELF | — |
| `balance:read` | View balances, append-only ledger & encashment requests | ORG | ORG | TEAM | SELF |
| `balance:adjust` | Post balance adjustments/reversals & run year-end/expiry jobs | ORG | ORG | — | — |
| `balance:encash_approve` | Approve/reject encashments & export payroll CSV | ORG | ORG | — | — |
| `report:read` | View analytics reports & export CSV/PDF | ORG | ORG | TEAM | SELF |
| `import_export:execute` | Bulk CSV/XLSX import & employee data export | ORG | ORG | — | — |
| `audit:read` | View immutable organization audit logs | ORG | — | — | — |

> **Seeded Account Note**: In `apps/api/prisma/seed.ts`, `hradmin@acme.local` is assigned both `HR_ADMIN` and `EMPLOYEE`, and `manager@acme.local` is assigned both `MANAGER` and `EMPLOYEE`. When a user has multiple roles, the backend `authenticate` middleware grants the **highest** data scope across their roles (`ORGANIZATION > LOCATION > DEPARTMENT > TEAM > SELF`). However, note that `GET /auth/me` (used by the UI) merges role permissions sequentially without `higherScope()` comparison, so keeping `EMPLOYEE` alongside `MANAGER` gives Marcus Chen `LEAVE_READ_SENSITIVE_REASON: SELF` for his own requests while keeping `TEAM` scope on manager views.

---

## 6. Features, by Role

**Audience**: Non-developer HR Admin

Menu items appear in the left sidebar based on your permissions (`apps/web/src/components/layout/AppShell.tsx`).

### 6.1 Employee (All Authenticated Employees)

**Visible Sidebar Items**: `Overview`, `Apply Leave`, `My Leave`, `My Calendar`, `Leave Balances`, `Holiday Calendar`, `Notifications`, `Team Calendar`, `Employees` (`SELF`-scoped), `Reports & Analytics`, `Profile & Security`.

1. **View Your Dashboard (`Overview`)**:
   1. Sign in at `http://localhost:5173/login`.
   2. On **Overview**, review your four KPI cards (**Available Paid Leave**, **Pending Requests**, **Consumed YTD**, **Next Holiday**), the **Leave Balance Breakdown** bar chart, your mini **Personal calendar**, **Recent Leave Requests**, and **Upcoming Holidays**.
   3. Use **Workspace Shortcuts** or top-right action buttons (**Apply Leave**, **Unread** notifications) to jump directly to tasks.

2. **Apply for Leave with Live Calculation Preview (`Apply Leave`)**:
   1. Click **Apply Leave** in the sidebar or top header.
   2. Select a **Leave Type** from the dropdown (each option shows your current available balance).
   3. Pick **Start Date** and **End Date**.
   4. Choose **Duration / Session** (single day: `Full Day`, `First Half (0.5d)`, `Second Half (0.5d)`, or `Hourly (Specific Window)` if enabled by the leave type; multi-day: **Start Day Session** `Full Day` or `Second Half (0.5d)` and **End Day Session** `Full Day` or `First Half (0.5d)`).
   5. For hourly requests, enter **Start Time (Local)** and **End Time (Local)** inside your scheduled shift window.
   6. Inspect the **Live Calculation Preview** panel on the right: verify the **Eligible** / **Blocked** badge, **Requested Units**, **Balance Impact**, **Calendar / Working / Off / Hol / Sandwich** day counts, and the day-by-day classification table.
   7. Enter **Reason for Leave** (minimum 3 characters), optional **Handover Notes**, optional **Emergency Contact**, and attach a **Supporting Document** (`.pdf`, `.png`, `.jpg`, `.jpeg`, or `.webp`, max 5 MB; required if the preview shows `* Required by policy`).
   8. Click **Save as Draft** to save without submitting, or **Submit Leave Request** to submit and reserve/route for approval.

3. **View History, Submit Drafts, Reply to Clarifications, Withdraw, Cancel, or Modify (`My Leave`)**:
   1. Open **My Leave** in the sidebar. Filter by reference/employee search or **All Statuses**.
   2. Click **Details** on any row to view **Reason**, **Day Breakdown**, **Attachments**, **Audit Timeline**, **Approval Routing**, and **Comments & Clarifications**.
   3. **Submit a Draft**: On a `DRAFT` application, optionally click **Upload Document** to attach supporting files, then click **Submit Draft**.
   4. **Reply to an Approver**: Type a message under **Comments & Clarifications** and click **Post**.
   5. **Withdraw a Pending Request**: On a `SUBMITTED` or `PENDING_*` request, click **Withdraw Request**, enter an optional reason, and click **Confirm Withdrawal** (releases reserved balance).
   6. **Cancel an Approved Leave**: On an `APPROVED` request, click **Cancel Leave**, enter **Cancellation Reason** (min 3 chars), and click **Confirm Cancellation**. Future leaves cancel immediately (`CANCELLED`) and restore balance via ledger reversal unless you check **Route cancellation through manager/HR approval even if leave has not started**; ongoing or past leaves automatically route for approval (`CANCELLATION_PENDING_APPROVAL`).
   7. **Modify an Approved Leave**: On an `APPROVED` request, click **Request Modification**, select **Proposed Start Date**, **Proposed End Date**, **Start Session**, and **End Session** (live preview updates automatically), enter **Modification Reason**, and click **Submit Modification Request**. Your original approved leave remains intact until the approver decides.

4. **Check Balances, Ledger History & Request Encashment (`Leave Balances`)**:
   1. Open **Leave Balances** in the sidebar and choose the **Leave Year** (`2025`, `2026`, or `2027`).
   2. Review each leave type card (**Available**, **Opening/Accr**, **Reserved**, **Consumed**) and scroll to **Ledger Transactions** (filterable by transaction type).
   3. If a leave type has encashment enabled and your balance exceeds the minimum retain threshold, click **Request Encashment** on its card, enter **Days to Encash** and **Reason**, and click **Submit Encashment Request**.

5. **View Calendars & Holidays (`My Calendar`, `Team Calendar`, `Holiday Calendar`)**:
   - **My Calendar**: Monthly grid showing your scheduled off days (`Off`), holidays, and leave events (`Prev` / `Today` / `Next`).
   - **Team Calendar**: Scope-filtered view of team leaves and holidays. When privacy mode is active (default for standard employees and managers), a banner confirms personal reasons and attachments are hidden.
   - **Holiday Calendar**: View official holidays for your assigned location/calendar by year (`2025`–`2027`).

6. **Manage Notifications & Preferences (`Notifications` and Top-Bar Bell)**:
   1. Click the bell icon in the header or open **Notifications** in the sidebar.
   2. On **Notification Center**, filter **Unread only**, click **View** to open the linked request/approval, or click **Mark read** / **Mark All Read**.
   3. Switch to **Preferences** to toggle **In-App** and **Email** delivery for optional events (events marked **Mandatory** are locked on).

7. **View Personal Leave Statement (`Reports & Analytics`)**:
   1. Open **Reports & Analytics**.
   2. Choose **Personal Statement** (or **Trends & Analytics** / **Balance & Utilization** scoped to `SELF`), select the **Leave Year**, and click **Export CSV** or **Export PDF** to download.

8. **Configure MFA & Active Sessions (`Profile & Security`)**:
   1. Click **Profile & Security** in the sidebar (or your name in the header).
   2. Under **Multi-Factor Authentication (TOTP)**, click **Configure Authenticator App**, scan the QR code in Google Authenticator / Authy / 1Password, enter the 6-digit code, and click **Enable**.
   3. Under **Active Sessions**, click the trash icon to revoke an individual session or **Sign Out All Devices** to revoke all sessions.

---

### 6.2 Manager / Approver (`MANAGER`)

**Additional Sidebar Items**: `Team Overview`, `Pending Approvals`, `Delegations` (plus `TEAM`-scoped `Employees` if granted `employee:read`, and `TEAM`-scoped `Team Calendar` and `Reports & Analytics`).

1. **Monitor Team Availability (`Team Overview`)**:
   1. Open **Team Overview** to see KPI cards (**Team Members**, **On Leave Today**, **Upcoming (14d)**, **Pending Approvals**), each team member's availability badge and current-year balances, and **Upcoming Team Absences (Next 14 Days)**.

2. **Approve, Reject, or Request Info (`Pending Approvals`)**:
   1. Open **Pending Approvals** (default tab: **Pending Queue**). Each row shows the reference number, employee, leave type, dates/units, current step, and SLA countdown/overdue badge.
   2. Click **Review** to inspect **Employee Reason**, **Day Breakdown**, **Attachments**, and **Comments & Info Requests**, or click **Approve** / **Reject** directly.
   3. For **Approve**, enter an optional comment and click **Confirm Approval** (advances to next step or finalizes approval and consumes balance).
   4. For **Reject**, enter a mandatory **Rejection Reason** (min 3 chars) and click **Confirm Rejection** (releases reserved balance).
   5. For **Request Info**, click **Review** -> **Request Info**, enter your question, and click **Send Request**.
   6. To review pending leave date changes, switch to the **Modifications** tab and click **Approve** or **Reject**.
   7. View past decisions under **Action History**.

3. **Delegate Approval Authority (`Delegations`)**:
   1. Open **Delegations** and click **New Delegation**.
   2. Choose a **Delegate Approver**, set **Start Date** and **End Date**, enter an optional **Reason**, and click **Create Delegation**.
   3. Click **Revoke** on an active delegation row to end it early.

4. **Run Team Utilization & Overlap Reports (`Reports & Analytics`)**:
   1. Open **Reports & Analytics** (badge shows `Scope: TEAM`).
   2. Use **Team & Overlaps** (detects multiple team members off on the same date; supports **Overlap Window Start** / **End** filters) and **Pending & SLA** (supports **Overdue SLA only** filter), then click **Export CSV** or **Export PDF**.

---

### 6.3 HR Administrator (`HR_ADMIN`)

**Additional Sidebar Items**: `HR Balances & Jobs`, `Bulk Import / Export`, `Leave Types`, `Leave Policies`, `Approval Workflows`, `Calendars & Shifts`, `Org Structure`, `Settings` (plus `ORG`-scoped `Employees`, `Pending Approvals`, `Team Overview`, `Reports & Analytics`, and `Email Delivery Logs` in `Notifications`; `HR_ADMIN` does **not** have `Delegations`, `Roles & RBAC`, or `Audit Logs`).

1. **Manage Employee Lifecycle (`Employees`)**:
   - **Onboard**: Click **Onboard Employee**, fill employee & assignment fields, check **Initialize prorated leave balances from policy upon onboarding**, and click **Onboard & Invite**.
   - **Edit**: Click the pencil icon (`Edit employee`) to update Legal Name, Department, Employment Status, Working Calendar, or Holiday Calendar with a Change Reason.
   - **Transfer**: Click the transfer icon (`Transfer employee`), pick **Effective Date**, updated Department/Designation/Location/Employment Type/Reporting Manager/Leave Policy, enter **Transfer Reason**, and click **Confirm Transfer**.
   - **Offboard**: Click the user-minus icon (`Offboard employee`), set **Last Working Date**, **Separation Type** (`RESIGNED`/`TERMINATED`), **Post-LWD Leaves Action** (`Cancel & Restore Balances` or `Flag for Review Only`), inspect the **Offboarding Impact Summary** (future leaves, pending approvals, direct reports, settlement preview), reassign pending approvals/direct reports if applicable, optionally check immediate auth deactivation or settlement encashment creation, enter **Offboarding Reason**, and click **Confirm Offboarding**. Use **Run Due Deactivations** to deactivate accounts whose LWD has passed.
   - **Rehire**: On a `RESIGNED`/`TERMINATED`/`NOTICE` employee, click the rehire icon (`Rehire employee`), set **Rehire Date**, new status, policy, and reason, and click **Confirm Rehire** (preserves prior employment and leave history).
   - **Timeline & Balances**: Click the history icon (`Employment history & balances`) on any employee row.

2. **Adjust Balances, Approve Encashments & Run Balance Jobs (`HR Balances & Jobs`)**:
   - **Adjustments & Reversals** tab: Click **New Adjustment / Reversal**, select Employee, Leave Type, Leave Year, and Type (`CREDIT`, `DEBIT`, or `REVERSAL` referencing an existing transaction), enter a **Mandatory Audit Reason**, and click **Post Ledger Entry**.
   - **Encashment & Payroll** tab: Filter by status, click **Approve** or **Reject** on pending requests, and click **Download CSV** or **Export & Mark Payroll Batch** to generate a payroll CSV and mark approved rows as `EXPORTED`.
   - **Accrual, Carry-Forward & Expiry** tab:
     1. **Periodic Leave Accrual Job**: Set **As-Of Date** and click **Run Idempotent Accrual**.
     2. **Year-End Carry-Forward & Lapse**: Enter **Closing Leave Year**, click **Preview Carry-Forward** to inspect carried vs expired days, then click **Execute Carry-Forward**.
     3. **Mid-Year Carry-Forward Expiry Check**: Enter **Target Leave Year** and **As-Of Date**, click **Preview Expiry**, then **Execute Expiry**.

3. **Bulk Import & Export (`Bulk Import / Export`)**:
   1. Select **Import Dataset Type** (`EMPLOYEES`, `OPENING_BALANCES`, `HOLIDAYS`, or `EMPLOYEE_UPDATES`).
   2. Optionally click **Template CSV** to download the expected column header template.
   3. Select a `.csv` or `.xlsx` file (max 10 MB) and click **Upload & Preview**.
   4. Review **Total Rows**, **Valid Rows**, **Failed Rows**, and **Duplicates Detected**; click **Download Error CSV** if any rows failed.
   5. Click **Confirm & Import X Valid Row(s)** to commit valid rows.
   6. Use **Export Employees CSV** / **Export Employees XLSX** at the top right to export the employee directory.

4. **Configure Leave Types (`Leave Types`)**:
   - Click **Seed Default Types** to add any missing defaults from the 17 enterprise templates, or click **Create Leave Type** to define a custom code, category (`LEAVE` or `WFH`), color, paid flag, half-day/hourly/negative/backdated options, and attachment threshold. Use the power icon to activate/deactivate without losing history.

5. **Configure Versioned Leave Policies (`Leave Policies`)**:
   - Click **New** to create a policy, or select an existing policy and click **Clone New Draft** to create a new editable `DRAFT` version.
   - Configure **Effective From**, **Pending Strategy** (`Reserve on Submission` or `Deduct on Approval`), add leave types, and set **Annual Days**, **Accrual Frequency**, **Proration**, **Sandwich Rule**, **Rounding**, **Carry-Forward Max**, **CF Priority**, **Encashment Max**, and **Approval Workflow Override**.
   - Click **Save Draft**, then **Activate** when ready. Click **Assign Policy** to assign it to employees by Department, Location, and/or Employment Type.

6. **Configure Approval Workflows (`Approval Workflows`)**:
   - Click **New Workflow** or select a workflow to edit **Min Days Rule**, **Max Days Rule**, **Priority**, **Organization Default**, and **Approval Steps** (set identical **Step Order** for parallel approvers, choose **Mode**, **Approver Type**, **SLA Hours**, **Escalation Target**, and auto-approve flag), then click **Save Changes**.

7. **Configure Working Calendars & Holiday Calendars (`Calendars & Shifts`)**:
   - **Working Calendars**: Click **New Working Calendar**, pick schedule type (`MON_FRI`, `MON_SAT`, `CUSTOM`, `ROTATING`), hours/day, cycle length, and per-day working/half-day flags; click **Assign** to apply to departments/locations.
   - **Holiday Calendars**: Click **New Holiday Calendar**, then **Add Holiday** or **Import CSV** (`name,date,holidayType,isHalfDay,description`), and **Assign** to departments/locations.

8. **Manage Organization Structure, Org Settings & Email Logs**:
   - **Org Structure**: Add `Departments`, `Designations`, `Locations`, and `Employment Types`.
   - **Settings**: Configure self-registration, employee ID login, password minimum length, lockout thresholds, max concurrent sessions, leave year type, pending balance strategy, and optional tenant SMTP / Amazon SES override.
   - **Notifications -> Email Delivery Logs**: Inspect `QUEUED`, `SENT`, and `FAILED` email delivery attempts.
   - **Pending Approvals (Org Override)**: Check **Show All Organization Queue**, click **Reassign** on stuck approvals, or click **Run SLA Escalation Check**.
   - **Reports & Analytics**: Access all 8 tabs including **Departments** and **Carry-Forward & Encashment**.

---

### 6.4 Super Administrator (`SUPER_ADMIN`)

**Additional Sidebar Items**: `Delegations`, `Roles & RBAC`, `Audit Logs` (plus all HR Admin, Manager, and Employee pages, and `organization`-level multi-org API access).

1. **Manage Roles & Permissions (`Roles & RBAC`)**:
   1. Open **Roles & RBAC** in the sidebar.
   2. Click **Custom Role** to create a new role (name + uppercase code), or select a system/custom role on the left.
   3. Set each of the 21 permission codes to `Denied`, `SELF`, `TEAM`, `DEPARTMENT`, `LOCATION`, or `ORGANIZATION`, then click **Save Matrix**.
2. **Inspect Immutable Audit Logs (`Audit Logs`)**:
   1. Open **Audit Logs** in the sidebar.
   2. Filter by action, entity type, or entity ID to inspect timestamp, actor, action badge, entity reference, and IP address.

---

## 7. Leave Rules Explained

**Audience**: Non-developer HR Admin

1. **Leave Types**: ELMS seeds **17 default leave types** (`ANNUAL`, `CASUAL`, `SICK`, `UNPAID`, `MATERNITY`, `PATERNITY`, `ADOPTION`, `BEREAVEMENT`, `MARRIAGE`, `COMP_OFF`, `STUDY`, `SABBATICAL`, `EMERGENCY`, `SPECIAL`, `MEDICAL`, `RELIGIOUS`, and `WFH`), and admins can create custom types. Each type defines whether it is paid (`isPaid`), category (`LEAVE` vs `WFH`), whether half-day (`allowHalfDay`), hourly (`allowHourly`), negative balances (`allowNegativeBalance`), or backdating (`allowBackdated`) are permitted, and whether supporting attachments are required above a day threshold.
2. **Policies & Versioning**: Leave rules live inside **Leave Policy Versions** (`DRAFT`, `ACTIVE`, `ARCHIVED`). Only `DRAFT` versions can be edited. When an employee submits a leave application, ELMS saves a permanent **policy snapshot** onto the request so later policy edits never alter in-flight or historical requests.
3. **Working-Day Calculation, Weekends & Holidays**:
   - Every calendar date between `startDate` and `endDate` is evaluated against the employee's assigned **Working Calendar** (`MON_FRI`, `MON_SAT`, `CUSTOM`, or `ROTATING` cycle) and **Holiday Calendar** in their IANA timezone.
   - Scheduled non-working days are classified as `WEEKEND` (`0` units).
   - Holidays of type `PUBLIC`, `REGIONAL`, or `COMPANY` are classified as `HOLIDAY` (`0` units, or `0.5` working units if `isHalfDay = true`). Note that `OPTIONAL` and `RESTRICTED` holidays do **not** automatically become `0`-unit holidays during calculation (`calculator.ts` lines 158–162).
   - If the selected range has zero working days, submission is blocked (`ZERO_WORKING_DAYS`).
4. **Sandwich Rule**: Configurable per leave type inside a policy version:
   - `DISABLED`: Weekends and holidays inside the range are never deducted.
   - `INTERVENING_WEEKENDS_ONLY`: Any weekend day flanked by working leave days inside the same request is reclassified as `SANDWICH` and counts as `1` unit.
   - `INTERVENING_ALL_NON_WORKING`: Both intervening weekends and holidays flanked by working leave days are reclassified as `SANDWICH` (`1` unit each).
5. **Half-Day & Hourly Leave**:
   - Single-day requests support `FULL` (`1.0`), `FIRST_HALF` (`0.5`), `SECOND_HALF` (`0.5`), or `HOURLY` (converted in the employee's timezone across DST transitions, validated inside the scheduled shift window, and converted to fractional days via `elapsedHours / hoursPerDay`).
   - Multi-day requests can only start with `FULL` or `SECOND_HALF` and end with `FULL` or `FIRST_HALF`.
6. **Balance Accounting (Available vs Reserved vs Consumed)**:
   - Every employee balance account tracks exact ledger components (`Decimal(8,3)` days):
     $$\text{Available Balance} = \text{Opening} + \text{Accrued} + \text{Carry Forward} + \text{Adjusted} - \text{Pending Reserved} - \text{Consumed} - \text{Expired} - \text{Encashed}$$
   - Under `RESERVE_ON_SUBMIT` (the default), submitting a leave posts a `RESERVE` ledger entry (moving days into `pendingReserved` and reducing `availableBalance`). Upon final approval, ELMS posts a `RELEASE` and a `CONSUME` entry. Upon rejection, withdrawal, or expiry, ELMS posts a `RELEASE`.
   - Under `DEDUCT_ON_APPROVAL`, no balance is reserved at submission; balance is re-checked under database lock and consumed (`CONSUME`) when finally approved.
   - Cancelling an already-approved leave posts a `REVERSAL` entry restoring the consumed days.
   - For `WFH` category leave types with `annualEntitlement = 0` and `allowNegativeBalance = false`, `deductibleUnits` is `0` (tracked separately from leave balances).
7. **Carry-Forward & Expiry**:
   - At year-end, the carry-forward job caps unused balance at `maxCarryForwardDays` (posting `CARRY_FORWARD` into the new year) and expires any excess (`EXPIRY`).
   - If `expiryMonths` is configured, the mid-year expiry job expires unused carry-forward balance after the expiry date, respecting `consumptionPriority` (`CARRY_FORWARD_FIRST` vs `CURRENT_FIRST`).
8. **Approval Flow & 15-State Lifecycle**:
   - On submission, ELMS snapshots the matching **Approval Workflow** (policy leave-type override -> rule-scored workflow by min/max days, department, location, leave type -> org default -> fallback `REPORTING_MANAGER`).
   - Steps execute sequentially by `stepOrder`; steps sharing the same `stepOrder` run in parallel (`PARALLEL`). Active **Delegations** automatically route assignments to the delegate, and **self-approval is strictly blocked** at both assignment resolution and decision time.
   - Overdue assignments beyond `slaHours` are escalated by the BullMQ SLA worker (or manual trigger) without auto-approving unless `allowAutoApproveOnTimeout` is explicitly enabled.

### Leave Application State Machine (`state-machine.ts`)

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SUBMITTED

  SUBMITTED --> PENDING_APPROVAL
  SUBMITTED --> PENDING_MANAGER_APPROVAL
  SUBMITTED --> PENDING_HR_REVIEW
  SUBMITTED --> PENDING_ADDITIONAL_APPROVAL
  SUBMITTED --> APPROVED
  SUBMITTED --> REJECTED
  SUBMITTED --> WITHDRAWN
  SUBMITTED --> EXPIRED

  PENDING_APPROVAL --> PENDING_MANAGER_APPROVAL
  PENDING_APPROVAL --> PENDING_HR_REVIEW
  PENDING_APPROVAL --> PENDING_ADDITIONAL_APPROVAL
  PENDING_APPROVAL --> PARTIALLY_APPROVED
  PENDING_APPROVAL --> APPROVED
  PENDING_APPROVAL --> REJECTED
  PENDING_APPROVAL --> WITHDRAWN
  PENDING_APPROVAL --> EXPIRED

  PENDING_MANAGER_APPROVAL --> PENDING_APPROVAL
  PENDING_MANAGER_APPROVAL --> PENDING_HR_REVIEW
  PENDING_MANAGER_APPROVAL --> PENDING_ADDITIONAL_APPROVAL
  PENDING_MANAGER_APPROVAL --> PARTIALLY_APPROVED
  PENDING_MANAGER_APPROVAL --> APPROVED
  PENDING_MANAGER_APPROVAL --> REJECTED
  PENDING_MANAGER_APPROVAL --> WITHDRAWN
  PENDING_MANAGER_APPROVAL --> EXPIRED

  PENDING_HR_REVIEW --> PENDING_APPROVAL
  PENDING_HR_REVIEW --> PENDING_MANAGER_APPROVAL
  PENDING_HR_REVIEW --> PENDING_ADDITIONAL_APPROVAL
  PENDING_HR_REVIEW --> PARTIALLY_APPROVED
  PENDING_HR_REVIEW --> APPROVED
  PENDING_HR_REVIEW --> REJECTED
  PENDING_HR_REVIEW --> WITHDRAWN
  PENDING_HR_REVIEW --> EXPIRED

  PENDING_ADDITIONAL_APPROVAL --> PENDING_APPROVAL
  PENDING_ADDITIONAL_APPROVAL --> PENDING_HR_REVIEW
  PENDING_ADDITIONAL_APPROVAL --> PARTIALLY_APPROVED
  PENDING_ADDITIONAL_APPROVAL --> APPROVED
  PENDING_ADDITIONAL_APPROVAL --> REJECTED
  PENDING_ADDITIONAL_APPROVAL --> WITHDRAWN
  PENDING_ADDITIONAL_APPROVAL --> EXPIRED

  PARTIALLY_APPROVED --> PENDING_ADDITIONAL_APPROVAL
  PARTIALLY_APPROVED --> PENDING_HR_REVIEW
  PARTIALLY_APPROVED --> APPROVED
  PARTIALLY_APPROVED --> REJECTED
  PARTIALLY_APPROVED --> CANCELLED
  PARTIALLY_APPROVED --> WITHDRAWN

  APPROVED --> CANCELLED
  APPROVED --> CANCELLATION_REQUESTED
  APPROVED --> REVOKED

  CANCELLATION_REQUESTED --> CANCELLATION_PENDING_APPROVAL
  CANCELLATION_REQUESTED --> CANCELLED
  CANCELLATION_REQUESTED --> APPROVED

  CANCELLATION_PENDING_APPROVAL --> CANCELLED
  CANCELLATION_PENDING_APPROVAL --> APPROVED

  REJECTED --> [*]
  CANCELLED --> [*]
  REVOKED --> [*]
  EXPIRED --> [*]
  WITHDRAWN --> [*]
```

---

## 8. Entity-Relationship Diagram

**Audience**: Developer

The PostgreSQL schema (`apps/api/prisma/schema.prisma`) contains **56 tables** across 5 domains. The complete overview diagram is also saved at [docs/diagrams/er-diagram.mmd](diagrams/er-diagram.mmd).

### 8.1 Full Schema Overview (56 Tables)

```mermaid
erDiagram
  organizations {
    uuid id PK
    varchar slug UK
    varchar code UK
    org_status status
  }
  organization_settings {
    uuid id PK
    uuid organization_id FK
  }
  users {
    uuid id PK
    uuid organization_id FK
    varchar official_email
    varchar employee_code_login
    account_status status
  }
  verification_tokens {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    token_purpose purpose
    varchar token_hash UK
  }
  user_sessions {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid family_id
  }
  login_attempts {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    boolean success
  }
  departments {
    uuid id PK
    uuid organization_id FK
    uuid parent_department_id FK
    uuid head_employee_id
    varchar code
  }
  designations {
    uuid id PK
    uuid organization_id FK
    varchar code
    int level
  }
  locations {
    uuid id PK
    uuid organization_id FK
    varchar code
    varchar timezone
  }
  employment_types {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  employee_profiles {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid employment_type_id FK
    uuid department_id FK
    uuid designation_id FK
    uuid location_id FK
    uuid work_schedule_id FK
    uuid holiday_calendar_id FK
    uuid leave_policy_id FK
    varchar employee_id
  }
  reporting_relationships {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid manager_id FK
    relationship_type relationship_type
  }
  employee_employment_history {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid changed_by FK
    varchar change_type
  }
  roles {
    uuid id PK
    uuid organization_id FK
    varchar code
    boolean is_system
  }
  permissions {
    uuid id PK
    varchar code UK
    varchar module
  }
  role_permissions {
    uuid role_id PK,FK
    uuid permission_id PK,FK
    data_scope scope
  }
  user_roles {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid role_id FK
    uuid assigned_by FK
  }
  audit_logs {
    uuid id PK
    uuid organization_id FK
    uuid actor_id FK
    varchar action
    varchar entity_type
    varchar entity_id
  }
  working_calendars {
    uuid id PK
    uuid organization_id FK
    varchar code
    schedule_type schedule_type
  }
  working_calendar_days {
    uuid id PK
    uuid working_calendar_id FK
    int day_index
    boolean is_working
  }
  holiday_calendars {
    uuid id PK
    uuid organization_id FK
    uuid location_id FK
    varchar code
    int year
  }
  holidays {
    uuid id PK
    uuid organization_id FK
    uuid holiday_calendar_id FK
    date date
    holiday_type holiday_type
  }
  leave_types {
    uuid id PK
    uuid organization_id FK
    varchar code
    leave_category category
  }
  leave_policies {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  leave_policy_versions {
    uuid id PK
    uuid organization_id FK
    uuid policy_id FK
    int version_number
    policy_version_status status
  }
  leave_policy_leave_types {
    uuid id PK
    uuid policy_version_id FK
    uuid leave_type_id FK
    uuid approval_workflow_id FK
  }
  leave_entitlements {
    uuid id PK
    uuid organization_id FK
    uuid policy_leave_type_id FK
    uuid employment_type_id FK
  }
  leave_accrual_rules {
    uuid id PK
    uuid policy_leave_type_id FK
    accrual_frequency frequency
  }
  leave_carry_forward_rules {
    uuid id PK
    uuid policy_leave_type_id FK
    boolean enabled
  }
  leave_encashment_rules {
    uuid id PK
    uuid policy_leave_type_id FK
    boolean enabled
  }
  employee_leave_policies {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid policy_id FK
    uuid assigned_by FK
  }
  leave_balance_accounts {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    int leave_year
    decimal available_balance
  }
  leave_balance_transactions {
    uuid id PK
    uuid organization_id FK
    uuid balance_account_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid leave_application_id FK
    uuid reversed_transaction_id FK
    uuid actor_id FK
    ledger_tx_type tx_type
  }
  leave_applications {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid policy_version_id FK
    uuid handover_person_id FK
    varchar reference_number
    leave_application_status status
  }
  leave_application_days {
    uuid id PK
    uuid leave_application_id FK
    date date
    day_classification day_type
  }
  leave_attachments {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid uploaded_by FK
    varchar storage_key
  }
  leave_application_history {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid actor_id FK
    leave_application_status to_status
  }
  leave_application_comments {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid author_id FK
    comment_visibility visibility
  }
  leave_cancellation_requests {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid requested_by FK
    uuid reviewed_by FK
    leave_change_request_status status
  }
  leave_modification_requests {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid requested_by FK
    uuid reviewed_by FK
    leave_change_request_status status
  }
  approval_workflows {
    uuid id PK
    uuid organization_id FK
    varchar code
    boolean is_default
  }
  approval_workflow_steps {
    uuid id PK
    uuid workflow_id FK
    int step_order
    approval_mode mode
    approver_type approver_type
  }
  approval_assignments {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid assigned_approver_id FK
    uuid delegated_from_id FK
    approval_assignment_status status
  }
  approval_actions {
    uuid id PK
    uuid organization_id FK
    uuid assignment_id FK
    uuid leave_application_id FK
    uuid actor_id FK
    approval_action_type action
  }
  approval_delegations {
    uuid id PK
    uuid organization_id FK
    uuid delegator_id FK
    uuid delegate_id FK
    uuid created_by FK
  }
  approval_escalations {
    uuid id PK
    uuid organization_id FK
    uuid assignment_id FK
    uuid leave_application_id FK
    uuid escalated_from_id FK
    uuid escalated_to_id FK
  }
  notification_templates {
    uuid id PK
    uuid organization_id FK
    varchar event_key
    notification_channel channel
  }
  notifications {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar event_key
    boolean is_read
  }
  email_logs {
    uuid id PK
    uuid organization_id FK
    varchar dedupe_key
    email_delivery_status status
  }
  notification_preferences {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar event_key
  }
  scheduled_jobs {
    uuid id PK
    uuid organization_id FK
    varchar job_type
    varchar period_key
  }
  leave_adjustments {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid ledger_tx_id FK
    uuid actor_id FK
  }
  leave_encashment_requests {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid reviewed_by FK
    uuid ledger_tx_id FK
    encashment_status status
  }
  import_jobs {
    uuid id PK
    uuid organization_id FK
    uuid created_by FK
    uuid confirmed_by FK
    import_type import_type
    import_job_status status
  }
  import_errors {
    uuid id PK
    uuid organization_id FK
    uuid import_job_id FK
    int row_number
  }
  export_jobs {
    uuid id PK
    uuid organization_id FK
    uuid created_by FK
    export_report_type report_type
    export_format format
  }

  organizations ||--o| organization_settings : "configures"
  organizations ||--o{ users : "owns"
  organizations ||--o{ departments : "owns"
  organizations ||--o{ designations : "owns"
  organizations ||--o{ locations : "owns"
  organizations ||--o{ employment_types : "owns"
  organizations ||--o{ employee_profiles : "owns"
  organizations ||--o{ roles : "defines"
  organizations ||--o{ working_calendars : "owns"
  organizations ||--o{ holiday_calendars : "owns"
  organizations ||--o{ leave_types : "owns"
  organizations ||--o{ leave_policies : "owns"
  organizations ||--o{ approval_workflows : "owns"
  organizations ||--o{ audit_logs : "records"
  organizations ||--o{ scheduled_jobs : "tracks"
  organizations ||--o{ notification_templates : "owns"
  organizations ||--o{ email_logs : "logs"
  organizations ||--o{ import_jobs : "tracks"
  organizations ||--o{ export_jobs : "tracks"

  users ||--o| employee_profiles : "linked_to"
  users ||--o{ user_sessions : "holds"
  users ||--o{ verification_tokens : "receives"
  users ||--o{ login_attempts : "attempts"
  users ||--o{ user_roles : "assigned"
  users ||--o{ notifications : "receives"
  users ||--o{ notification_preferences : "configures"

  roles ||--o{ role_permissions : "grants"
  permissions ||--o{ role_permissions : "referenced_by"
  roles ||--o{ user_roles : "assigned_via"

  departments ||--o{ departments : "parent_of"
  departments ||--o{ employee_profiles : "contains"
  designations ||--o{ employee_profiles : "classifies"
  locations ||--o{ employee_profiles : "hosts"
  locations ||--o{ holiday_calendars : "scoped_to"
  employment_types ||--o{ employee_profiles : "categorizes"
  employment_types ||--o{ leave_entitlements : "qualifies"

  employee_profiles ||--o{ reporting_relationships : "reports_to"
  employee_profiles ||--o{ reporting_relationships : "manages"
  employee_profiles ||--o{ employee_employment_history : "logs_changes"
  employee_profiles ||--o{ employee_leave_policies : "assigned"
  employee_profiles ||--o{ leave_balance_accounts : "owns"
  employee_profiles ||--o{ leave_balance_transactions : "affects"
  employee_profiles ||--o{ leave_applications : "submits"
  employee_profiles ||--o{ leave_adjustments : "adjusted_for"
  employee_profiles ||--o{ leave_encashment_requests : "requests"

  working_calendars ||--o{ working_calendar_days : "defines"
  working_calendars ||--o{ employee_profiles : "schedules"
  holiday_calendars ||--o{ holidays : "contains"
  holiday_calendars ||--o{ employee_profiles : "assigned_to"

  leave_policies ||--o{ leave_policy_versions : "versions"
  leave_policies ||--o{ employee_leave_policies : "assigned_via"
  leave_policies ||--o{ employee_profiles : "current_policy"
  leave_policy_versions ||--o{ leave_policy_leave_types : "configures"
  leave_policy_versions ||--o{ leave_applications : "snapshotted_by"
  leave_types ||--o{ leave_policy_leave_types : "configured_in"
  leave_types ||--o{ leave_balance_accounts : "tracked_in"
  leave_types ||--o{ leave_applications : "requested_for"
  leave_policy_leave_types ||--o{ leave_entitlements : "tiers"
  leave_policy_leave_types ||--o| leave_accrual_rules : "accrues_via"
  leave_policy_leave_types ||--o| leave_carry_forward_rules : "carries_via"
  leave_policy_leave_types ||--o| leave_encashment_rules : "encashes_via"
  approval_workflows ||--o{ leave_policy_leave_types : "overrides_routing"

  leave_balance_accounts ||--o{ leave_balance_transactions : "appends"
  leave_balance_transactions ||--o{ leave_balance_transactions : "reversed_by"
  leave_balance_transactions ||--o| leave_adjustments : "backs"
  leave_balance_transactions ||--o| leave_encashment_requests : "settles"

  leave_applications ||--o{ leave_application_days : "breaks_down"
  leave_applications ||--o{ leave_attachments : "attaches"
  leave_applications ||--o{ leave_application_history : "audits_state"
  leave_applications ||--o{ leave_application_comments : "discusses"
  leave_applications ||--o{ leave_balance_transactions : "reserves_consumes"
  leave_applications ||--o{ approval_assignments : "routed_to"
  leave_applications ||--o{ approval_actions : "acted_upon"
  leave_applications ||--o{ approval_escalations : "escalated"
  leave_applications ||--o{ leave_cancellation_requests : "cancels_via"
  leave_applications ||--o{ leave_modification_requests : "modifies_via"

  approval_workflows ||--o{ approval_workflow_steps : "contains"
  approval_assignments ||--o{ approval_actions : "records"
  approval_assignments ||--o{ approval_escalations : "triggers"
  users ||--o{ approval_delegations : "delegates_or_receives"

  import_jobs ||--o{ import_errors : "logs"
```

### 8.2 Domain 1: Identity, Organization & RBAC (17 Tables)

```mermaid
erDiagram
  organizations {
    uuid id PK
    varchar slug UK
    varchar code UK
  }
  organization_settings {
    uuid id PK
    uuid organization_id FK
  }
  users {
    uuid id PK
    uuid organization_id FK
    varchar official_email
    varchar employee_code_login
  }
  verification_tokens {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar token_hash UK
  }
  user_sessions {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid family_id
  }
  login_attempts {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
  }
  departments {
    uuid id PK
    uuid organization_id FK
    uuid parent_department_id FK
  }
  designations {
    uuid id PK
    uuid organization_id FK
  }
  locations {
    uuid id PK
    uuid organization_id FK
  }
  employment_types {
    uuid id PK
    uuid organization_id FK
  }
  employee_profiles {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid department_id FK
    uuid designation_id FK
    uuid location_id FK
    uuid employment_type_id FK
  }
  reporting_relationships {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid manager_id FK
  }
  employee_employment_history {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid changed_by FK
  }
  roles {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  permissions {
    uuid id PK
    varchar code UK
  }
  role_permissions {
    uuid role_id PK,FK
    uuid permission_id PK,FK
  }
  user_roles {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    uuid role_id FK
    uuid assigned_by FK
  }

  organizations ||--o| organization_settings : "has"
  organizations ||--o{ users : "contains"
  organizations ||--o{ departments : "owns"
  organizations ||--o{ designations : "owns"
  organizations ||--o{ locations : "owns"
  organizations ||--o{ employment_types : "owns"
  organizations ||--o{ employee_profiles : "employs"
  organizations ||--o{ roles : "defines"
  users ||--o| employee_profiles : "profile"
  users ||--o{ verification_tokens : "tokens"
  users ||--o{ user_sessions : "sessions"
  users ||--o{ login_attempts : "logins"
  users ||--o{ user_roles : "roles"
  roles ||--o{ user_roles : "grants"
  roles ||--o{ role_permissions : "permissions"
  permissions ||--o{ role_permissions : "assigned"
  departments ||--o{ departments : "hierarchy"
  departments ||--o{ employee_profiles : "staff"
  designations ||--o{ employee_profiles : "rank"
  locations ||--o{ employee_profiles : "site"
  employment_types ||--o{ employee_profiles : "category"
  employee_profiles ||--o{ reporting_relationships : "employee_manager"
  employee_profiles ||--o{ employee_employment_history : "timeline"
```

| Table | Purpose |
| --- | --- |
| `organizations` | Multi-tenant organization root (`id`, `slug`, `code`, `status`, `default_timezone`). |
| `organization_settings` | Tenant security, password policy, lockout, leave year, pending strategy, and encrypted SMTP/SSO settings. |
| `users` | Authentication accounts (`official_email`, `employee_code_login`, Argon2id `password_hash`, MFA secret, lockout counters). |
| `verification_tokens` | Single-use SHA-256 hashed tokens for `INVITE_ACTIVATION`, `EMAIL_VERIFICATION`, and `PASSWORD_RESET`. |
| `user_sessions` | Refresh-token family tracking (`family_id`, `refresh_token_hash`, `revoked_at`) for token rotation and reuse detection. |
| `login_attempts` | Security audit log of successful and failed login attempts with IP and user-agent metadata. |
| `departments` | Hierarchical organizational units with optional `parent_department_id` and `head_employee_id`. |
| `designations` | Job titles and hierarchy levels (`level`). |
| `locations` | Physical/regional offices with country, state, city, and IANA `timezone`. |
| `employment_types` | Employment classifications (e.g., `PERMANENT`, `CONTRACT`, `PROBATION`, `INTERN`, `PART_TIME`). |
| `employee_profiles` | Employee HR record linking user, structure, joining/probation/last working dates, calendar, and policy. |
| `reporting_relationships` | Effective-dated `PRIMARY` and `SECONDARY` manager assignments. |
| `employee_employment_history` | Immutable timeline of onboarding, edits, transfers, offboarding, and rehiring snapshots. |
| `roles` | Organization-scoped system and custom roles (`SUPER_ADMIN`, `HR_ADMIN`, `MANAGER`, `EMPLOYEE`, etc.). |
| `permissions` | Global catalog of the 21 granular permission codes (`module`, `code`, `description`). |
| `role_permissions` | Maps roles to permissions with `DataScope` (`SELF`, `TEAM`, `DEPARTMENT`, `LOCATION`, `ORGANIZATION`). |
| `user_roles` | Assigns roles (and optional `scope_override`) to users within an organization. |

### 8.3 Domain 2: Leave Configuration & Calendars (13 Tables)

```mermaid
erDiagram
  working_calendars {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  working_calendar_days {
    uuid id PK
    uuid working_calendar_id FK
    int day_index
  }
  holiday_calendars {
    uuid id PK
    uuid organization_id FK
    uuid location_id FK
    int year
  }
  holidays {
    uuid id PK
    uuid organization_id FK
    uuid holiday_calendar_id FK
    date date
  }
  leave_types {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  leave_policies {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  leave_policy_versions {
    uuid id PK
    uuid organization_id FK
    uuid policy_id FK
    int version_number
  }
  leave_policy_leave_types {
    uuid id PK
    uuid policy_version_id FK
    uuid leave_type_id FK
    uuid approval_workflow_id FK
  }
  leave_entitlements {
    uuid id PK
    uuid organization_id FK
    uuid policy_leave_type_id FK
    uuid employment_type_id FK
  }
  leave_accrual_rules {
    uuid id PK
    uuid policy_leave_type_id FK
  }
  leave_carry_forward_rules {
    uuid id PK
    uuid policy_leave_type_id FK
  }
  leave_encashment_rules {
    uuid id PK
    uuid policy_leave_type_id FK
  }
  employee_leave_policies {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid policy_id FK
  }

  working_calendars ||--o{ working_calendar_days : "day_rules"
  holiday_calendars ||--o{ holidays : "contains"
  leave_policies ||--o{ leave_policy_versions : "versions"
  leave_policies ||--o{ employee_leave_policies : "assigned"
  leave_policy_versions ||--o{ leave_policy_leave_types : "rules"
  leave_types ||--o{ leave_policy_leave_types : "configured_in"
  leave_policy_leave_types ||--o{ leave_entitlements : "overrides"
  leave_policy_leave_types ||--o| leave_accrual_rules : "accrual"
  leave_policy_leave_types ||--o| leave_carry_forward_rules : "carry_forward"
  leave_policy_leave_types ||--o| leave_encashment_rules : "encashment"
```

| Table | Purpose |
| --- | --- |
| `working_calendars` | Workweek or rotating shift schedules (`MON_FRI`, `MON_SAT`, `CUSTOM`, `ROTATING`, `hours_per_day`). |
| `working_calendar_days` | Per-day working flag, shift start/end times, break minutes, and half-day indicator. |
| `holiday_calendars` | Year- and optional location-scoped holiday calendar containers. |
| `holidays` | Individual holiday dates (`PUBLIC`, `REGIONAL`, `COMPANY`, `OPTIONAL`, `RESTRICTED`) and half-day flag. |
| `leave_types` | Organization leave categories (`LEAVE` / `WFH`), paid flag, half-day/hourly/backdate/attachment settings. |
| `leave_policies` | Named policy containers assigned to employee cohorts. |
| `leave_policy_versions` | Effective-dated versions (`DRAFT`, `ACTIVE`, `ARCHIVED`), leave year type, and `pending_strategy`. |
| `leave_policy_leave_types` | Per-leave-type policy settings (entitlement, min/max duration, notice, sandwich rule, workflow override). |
| `leave_entitlements` | Optional entitlement overrides by employment type and tenure month range. |
| `leave_accrual_rules` | Accrual frequency (`FRONT_LOADED`, `MONTHLY`, `QUARTERLY`, `DAILY`, `CUSTOM`), proration, and rounding. |
| `leave_carry_forward_rules` | Year-end carry-forward toggle, cap, expiry months, and consumption priority. |
| `leave_encashment_rules` | Encashment toggle, minimum balance to retain, maximum days, and HR approval requirement. |
| `employee_leave_policies` | Effective-dated history of which leave policy is assigned to each employee. |

### 8.4 Domain 3: Leave Transactions & Balance Ledger (9 Tables)

```mermaid
erDiagram
  leave_balance_accounts {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    int leave_year
  }
  leave_balance_transactions {
    uuid id PK
    uuid organization_id FK
    uuid balance_account_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid leave_application_id FK
    uuid reversed_transaction_id FK
  }
  leave_applications {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid policy_version_id FK
    uuid handover_person_id FK
    varchar reference_number
  }
  leave_application_days {
    uuid id PK
    uuid leave_application_id FK
    date date
  }
  leave_attachments {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid uploaded_by FK
  }
  leave_application_history {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid actor_id FK
  }
  leave_application_comments {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid author_id FK
  }
  leave_cancellation_requests {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid requested_by FK
    uuid reviewed_by FK
  }
  leave_modification_requests {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid requested_by FK
    uuid reviewed_by FK
  }

  leave_balance_accounts ||--o{ leave_balance_transactions : "ledger_entries"
  leave_balance_transactions ||--o{ leave_balance_transactions : "reverses"
  leave_applications ||--o{ leave_balance_transactions : "reserves_consumes"
  leave_applications ||--o{ leave_application_days : "daily_breakdown"
  leave_applications ||--o{ leave_attachments : "supporting_docs"
  leave_applications ||--o{ leave_application_history : "state_transitions"
  leave_applications ||--o{ leave_application_comments : "clarifications"
  leave_applications ||--o{ leave_cancellation_requests : "cancellations"
  leave_applications ||--o{ leave_modification_requests : "modifications"
```

| Table | Purpose |
| --- | --- |
| `leave_balance_accounts` | Row-locked (`FOR UPDATE`) materialized summary per `(organization_id, employee_id, leave_type_id, leave_year)`. |
| `leave_balance_transactions` | **Append-only** immutable ledger (`OPENING`, `ACCRUAL`, `CARRY_FORWARD`, `ADJUSTMENT`, `RESERVE`, `RELEASE`, `CONSUME`, `EXPIRY`, `ENCASHMENT`, `REVERSAL`). |
| `leave_applications` | Leave requests with frozen policy/workflow snapshots, calculation totals, 15-state `status`, and `idempotency_key`. |
| `leave_application_days` | Per-date breakdown (`WORKING`, `WEEKEND`, `HOLIDAY`, `SANDWICH`), unit value, and hourly duration. |
| `leave_attachments` | Metadata and storage keys for private supporting files (PDF/PNG/JPEG/WEBP). |
| `leave_application_history` | Append-only state machine transition log (`from_status`, `to_status`, `actor_id`, `approval_step`, `comment`). |
| `leave_application_comments` | Clarification messages and comments between applicants, approvers, and HR. |
| `leave_cancellation_requests` | Tracks direct and approval-routed cancellation requests on approved leaves. |
| `leave_modification_requests` | Tracks proposed date/session modifications on approved leaves while preserving `original_snapshot_json`. |

### 8.5 Domain 4: Approvals & Notifications (10 Tables)

```mermaid
erDiagram
  approval_workflows {
    uuid id PK
    uuid organization_id FK
    varchar code
  }
  approval_workflow_steps {
    uuid id PK
    uuid workflow_id FK
    int step_order
  }
  approval_assignments {
    uuid id PK
    uuid organization_id FK
    uuid leave_application_id FK
    uuid assigned_approver_id FK
    uuid delegated_from_id FK
  }
  approval_actions {
    uuid id PK
    uuid organization_id FK
    uuid assignment_id FK
    uuid leave_application_id FK
    uuid actor_id FK
  }
  approval_delegations {
    uuid id PK
    uuid organization_id FK
    uuid delegator_id FK
    uuid delegate_id FK
  }
  approval_escalations {
    uuid id PK
    uuid organization_id FK
    uuid assignment_id FK
    uuid leave_application_id FK
    uuid escalated_from_id FK
    uuid escalated_to_id FK
  }
  notification_templates {
    uuid id PK
    uuid organization_id FK
    varchar event_key
  }
  notifications {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar event_key
  }
  email_logs {
    uuid id PK
    uuid organization_id FK
    varchar dedupe_key
  }
  notification_preferences {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    varchar event_key
  }

  approval_workflows ||--o{ approval_workflow_steps : "steps"
  approval_assignments ||--o{ approval_actions : "actions"
  approval_assignments ||--o{ approval_escalations : "escalations"
```

| Table | Purpose |
| --- | --- |
| `approval_workflows` | Configurable routing definitions with `routing_rules_json` (`minDays`, `maxDays`, `priority`, etc.) and `is_default`. |
| `approval_workflow_steps` | Sequential/parallel step definitions, approver types, `sla_hours`, and escalation targets. |
| `approval_assignments` | Individual approver tasks per leave step (`PENDING`, `APPROVED`, `REJECTED`, `DELEGATED`, `ESCALATED`, `REASSIGNED`, `CANCELLED`). |
| `approval_actions` | Immutable record of approver decisions (`APPROVE`, `REJECT`, `REQUEST_INFO`, `DELEGATE`, `ESCALATE`, `REASSIGN`). |
| `approval_delegations` | Time-bounded authority delegation from one approver to another (`start_date`, `end_date`, `scope_json`). |
| `approval_escalations` | Records SLA breach escalations and target approver handoffs. |
| `notification_templates` | Optional per-organization `EMAIL` and `IN_APP` template overrides by `event_key`. |
| `notifications` | User in-app notification inbox rows (`is_read`, `read_at`, `entity_type`, `entity_id`). |
| `email_logs` | Outbound email delivery log (`QUEUED`, `SENT`, `FAILED`), retry count, and `dedupe_key`. |
| `notification_preferences` | Per-user `email_enabled` and `in_app_enabled` toggles for optional notification events. |

### 8.6 Domain 5: Administration, Jobs, Imports & Exports (7 Tables)

```mermaid
erDiagram
  audit_logs {
    uuid id PK
    uuid organization_id FK
    uuid actor_id FK
    varchar action
  }
  scheduled_jobs {
    uuid id PK
    uuid organization_id FK
    varchar job_type
    varchar period_key
  }
  leave_adjustments {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid ledger_tx_id FK
    uuid actor_id FK
  }
  leave_encashment_requests {
    uuid id PK
    uuid organization_id FK
    uuid employee_id FK
    uuid leave_type_id FK
    uuid reviewed_by FK
    uuid ledger_tx_id FK
  }
  import_jobs {
    uuid id PK
    uuid organization_id FK
    uuid created_by FK
    uuid confirmed_by FK
  }
  import_errors {
    uuid id PK
    uuid organization_id FK
    uuid import_job_id FK
  }
  export_jobs {
    uuid id PK
    uuid organization_id FK
    uuid created_by FK
  }

  import_jobs ||--o{ import_errors : "row_errors"
```

| Table | Purpose |
| --- | --- |
| `audit_logs` | Append-only audit trail protected by DB update-prevention trigger (`trg_audit_logs_prevent_update`). |
| `scheduled_jobs` | Execution history and summary JSON for `LEAVE_ACCRUAL`, `LEAVE_YEAR_END`, and `CARRY_FORWARD_EXPIRY` jobs. |
| `leave_adjustments` | HR-initiated `CREDIT`, `DEBIT`, and `REVERSAL` records linked 1:1 to `leave_balance_transactions`. |
| `leave_encashment_requests` | Employee/HR encashment workflow (`PENDING`, `APPROVED`, `REJECTED`, `EXPORTED`) and `payroll_batch_ref`. |
| `import_jobs` | Bulk CSV/XLSX import runs (`PREVIEWED`, `COMPLETED`, `PARTIALLY_COMPLETED`, `FAILED`) with row counts. |
| `import_errors` | Row-level validation error details for downloadable error CSVs. |
| `export_jobs` | Report export metadata (`CSV` / `PDF`, `report_type`, `scope`, `storage_key`) for synchronous and async downloads. |

---

## 9. System Architecture

**Audience**: Developer

### 9.1 End-to-End Infrastructure & Data Flow

This diagram is also saved at [docs/diagrams/architecture.mmd](diagrams/architecture.mmd).

```mermaid
flowchart TB
  Browser["Browser (React 19 + Vite + TanStack Query + Tailwind CSS)"]

  subgraph API_Host["Backend API & In-Process / Dedicated Workers (Node.js 22 + Express 5 + TypeScript)"]
    Middleware["Security & Auth Pipeline<br/>Helmet · CORS · Rate Limit · CSRF · JWT Auth · Tenant Resolve · RBAC Scope · Zod"]
    Modules["Express Feature Modules (/api/v1/*)<br/>auth · organizations · roles · employees · leave-types · calendars<br/>policies · workflows · leaves · approvals · balances<br/>notifications · dashboard · imports · reports · audit · health"]
    subgraph Engines["4 Independent Core Domain Engines"]
      Calc["Leave Calculation Engine<br/>(Schedules, Holidays, Half/Hourly/DST, Sandwich, Proration)"]
      Ledger["Balance Ledger Engine<br/>(Append-Only Ledger, FOR UPDATE Lock, Idempotency)"]
      Workflow["Approval Workflow Engine<br/>(15-State Machine, Routing, Delegation, SLA Escalation)"]
      Notif["Notification Engine<br/>(Templates, Preferences, In-App, BullMQ Dedupe)"]
    end
    StorageAdapter["Storage Adapter<br/>(local ./uploads or S3 Signed URLs)"]
    ExportWorker["Report Export Worker<br/>(CSV / PDFKit)"]
  end

  subgraph Infra["Backing Infrastructure"]
    Postgres[("PostgreSQL 16<br/>(56 Tables · Row Locks · Immutability Triggers)")]
    Redis[("Redis 7<br/>(BullMQ Queues: notifications.email,<br/>elms-approval-sla, reports.export)")]
    SMTP["SMTP Server<br/>(Dev: Mailpit :1025/:8025 · Prod: SES/SMTP)"]
    ObjectStore["Object Storage<br/>(Dev: ./uploads or MinIO :9000/:9001 · Prod: S3)"]
  end

  Browser -->|"HTTPS / REST JSON (/api/v1/*)<br/>Bearer JWT + HttpOnly Refresh Cookie + X-CSRF-Token"| Middleware
  Middleware --> Modules
  Modules --> Calc
  Modules --> Ledger
  Modules --> Workflow
  Modules -->|"Post-commit dispatch"| Notif
  Modules --> StorageAdapter
  Modules -->|"Prisma ORM"| Postgres
  Ledger -->|"SELECT ... FOR UPDATE"| Postgres
  Workflow -->|"State + Assignments"| Postgres
  Notif -->|"In-App + EmailLog"| Postgres
  Notif -->|"Enqueue email job"| Redis
  Redis -->|"BullMQ Workers (server.ts / worker.ts)"| Notif
  Redis -->|"Check overdue SLA (every 5m)"| Workflow
  Redis -->|"Async CSV/PDF export"| ExportWorker
  Notif -->|"Nodemailer SMTP"| SMTP
  StorageAdapter --> ObjectStore
  ExportWorker --> ObjectStore
```

### 9.2 Backend Module Layout (Modules vs. 4 Domain Engines)

```mermaid
flowchart LR
  subgraph HTTP["Express Feature Modules (apps/api/src/modules/)"]
    M_Leaves["leaves/"]
    M_Approvals["approvals/"]
    M_Balances["balances/"]
    M_Employees["employees/"]
    M_Notif["notifications/"]
    M_Reports["reports/"]
    M_Imports["imports/"]
    M_Config["leave-types/ · policies/ · calendars/ · workflows/"]
    M_Core["auth/ · organizations/ · roles/ · audit/ · dashboard/ · health/"]
  end

  subgraph CoreEngines["4 Independent Core Domain Engines (apps/api/src/engines/)"]
    E_Calc["leave-calculation/<br/>calculator.ts · proration.ts · timezone.ts"]
    E_Ledger["balance-ledger/<br/>ledger.service.ts · accrual.service.ts<br/>carry-forward.service.ts · onboarding.service.ts"]
    E_Workflow["approval-workflow/<br/>workflow.service.ts · state-machine.ts<br/>resolver.ts · sla.worker.ts"]
    E_Notif["notification-engine/<br/>notification.service.ts · email.worker.ts<br/>mailer.ts · templates.ts"]
  end

  M_Leaves --> E_Calc
  M_Leaves --> E_Ledger
  M_Leaves --> E_Workflow
  M_Leaves --> E_Notif

  M_Approvals --> E_Workflow
  M_Approvals --> E_Notif

  M_Balances --> E_Ledger
  M_Balances --> E_Notif

  M_Employees --> E_Ledger
  M_Employees --> E_Workflow
  M_Employees --> E_Notif

  E_Workflow --> E_Ledger
```

### 9.3 End-to-End Leave Submission -> Approval -> Ledger -> Notification Sequence

Traced directly from `ApplyLeavePage.tsx`, `leaves.service.ts`, `PendingApprovalsPage.tsx`, `approvals.service.ts`, `workflow.service.ts`, `ledger.service.ts`, `notification.service.ts`, and `email.worker.ts`:

```mermaid
sequenceDiagram
  autonumber
  actor Emp as Employee (React Web)
  actor Mgr as Manager (React Web)
  participant API as Express API & Services
  participant Calc as Leave Calculation Engine
  participant WF as Approval Workflow Engine
  participant Ledger as Balance Ledger Engine
  participant DB as PostgreSQL
  participant Notif as Notification Engine
  participant Queue as Redis / BullMQ
  participant Mail as SMTP / Mailpit

  Emp->>API: POST /api/v1/leaves (Idempotency-Key, submitImmediately=true)
  API->>DB: BEGIN TRANSACTION + SELECT ... FOR UPDATE (employee_profiles, leave_balance_accounts)
  API->>Calc: calculateLeaveBreakdown()
  Calc-->>API: workingDays, sandwichDays, deductibleUnits, days[]
  API->>DB: INSERT leave_applications (policySnapshotJson, status=SUBMITTED) + leave_application_days
  API->>Ledger: reserveBalanceOnSubmit() -> postLedgerTransaction(RESERVE)
  Ledger->>DB: INSERT leave_balance_transactions (RESERVE) + UPDATE pending_reserved, available_balance
  API->>WF: initializeWorkflowOnSubmit()
  WF->>DB: UPDATE workflowSnapshotJson + INSERT approval_assignments (PENDING) + transitionLeaveStatus(PENDING_MANAGER_APPROVAL)
  API->>DB: INSERT audit_logs + COMMIT
  API->>Notif: dispatchManyNotifications(LEAVE_SUBMITTED, APPROVAL_REQUIRED)
  Notif->>DB: INSERT notifications (in-app) + email_logs (QUEUED)
  Notif->>Queue: Enqueue send-email job (notifications.email)
  API-->>Emp: 201 Created (referenceNumber, status)
  Queue->>Mail: Email worker sends SMTP email -> UPDATE email_logs (SENT)

  Mgr->>API: POST /api/v1/approvals/:assignmentId/approve (Idempotency-Key)
  API->>DB: BEGIN TRANSACTION + SELECT ... FOR UPDATE (approval_assignments, leave_applications)
  API->>WF: processApprovalDecision(APPROVE)
  WF->>WF: Verify non-self approver / active delegation
  WF->>DB: UPDATE approval_assignments (APPROVED) + INSERT approval_actions + transitionLeaveStatus(APPROVED)
  WF->>Ledger: consumeBalanceOnApproval()
  Ledger->>DB: Lock leave_balance_accounts + INSERT RELEASE + INSERT CONSUME + UPDATE consumed, pending_reserved
  WF->>DB: INSERT audit_logs + COMMIT
  API->>Notif: dispatchNotification(LEAVE_APPROVED)
  Notif->>DB: INSERT notifications (in-app) + email_logs (QUEUED)
  Notif->>Queue: Enqueue send-email job
  API-->>Mgr: 200 OK (leaveStatus=APPROVED)
  Queue->>Mail: Email worker delivers approval email
```

### 9.4 Core Architectural Mechanisms

- **Multi-Tenancy (`organization_id`)**: Every tenant-owned table includes `organization_id`. `authenticate` resolves `req.auth.organizationId` from the verified JWT/session, and `resolveTenant` permits switching via `X-Organization-Id` **only** when `MULTI_ORG_ENABLED=true` and the caller has the `SUPER_ADMIN` role.
- **Authentication & CSRF Flow**:
  - `POST /auth/login` verifies Argon2id (or bcrypt) password hashes, tracks failed attempts and lockouts (`maxFailedLogins`, `lockoutDurationMinutes`), handles optional TOTP MFA challenge, and issues a short-lived Bearer JWT (`JWT_ACCESS_TTL=15m`) plus an `HttpOnly` rotating refresh cookie (`elms_refresh` on `/api/v1/auth`) and a signed CSRF cookie (`elms_csrf`).
  - `POST /auth/refresh` requires a matching `X-CSRF-Token` header and detects replay of already-revoked refresh tokens, immediately revoking the entire session `family_id`.
- **Append-Only Balance Ledger**: `leave_balance_transactions` never mutates or deletes rows—enforced by both service code and the PostgreSQL `BEFORE UPDATE` trigger `trg_leave_balance_transactions_prevent_update`. Errors are corrected exclusively via `REVERSAL` entries referencing `reversed_transaction_id`.
- **Immutable Audit Logging**: `audit_logs` records actor, action, entity type/ID, before/after JSON snapshots, reason, IP, user-agent, and `requestId`. No update or delete API endpoints exist, and `trg_audit_logs_prevent_update` blocks direct SQL updates (allowing only FK `ON DELETE SET NULL` for `actor_id`).
- **Background Jobs (BullMQ)**:
  - `notifications.email`: Asynchronous email dispatch with 5 exponential-backoff retries and `dedupeKey` deduplication (falls back to direct SMTP attempt if Redis is unavailable in non-test environments).
  - `elms-approval-sla`: Repeatable job running every 5 minutes (`5 * 60 * 1000` ms) to escalate overdue `PENDING` approval assignments.
  - `reports.export`: Asynchronous CSV/PDF export worker (`concurrency: 3`) with synchronous fallback if Redis is unavailable.
  - Note: In `apps/api/src/server.ts`, workers run in-process when `ENABLE_WORKERS=true` (dev default); in production (`ENABLE_WORKERS=false`), run the dedicated worker entrypoint (`node dist/worker.js`).

---

## 10. Project Structure

**Audience**: Developer

Annotated repository layout (two levels deep under top-level directories):

```text
ELMS/
├── apps/
│   ├── api/                        # Node.js + Express + TypeScript backend
│   │   ├── prisma/                 # schema.prisma (56 tables), SQL migrations, seed.ts, bootstrap-prod.ts, rbac-catalog.ts
│   │   ├── src/                    # config/, engines/, middleware/, modules/, types/, utils/, app.ts, server.ts, worker.ts
│   │   ├── tests/                  # Vitest unit/, integration/, and k6 load/ suites
│   │   └── uploads/                # Local dev storage for leave attachments & report exports
│   └── web/                        # React 19 + TypeScript + Vite SPA
│       └── src/                    # components/, features/, lib/api-client.ts, App.tsx, main.tsx
├── packages/
│   └── shared/                     # @elms/shared workspace package
│       └── src/                    # constants.ts (roles, permissions, enums), schemas.ts, index.ts
├── docs/                           # Governance, RBAC, design, and user documentation
│   ├── diagrams/                   # Standalone Mermaid sources (er-diagram.mmd, architecture.mmd)
│   └── *.md                        # PHASE_PLAN.md, RBAC_MATRIX.md, DESIGN_SYSTEM.md, REQUIREMENTS_ANALYSIS.md, USER_GUIDE.md
├── e2e/                            # Playwright end-to-end browser specs (elms.spec.ts)
├── nginx/                          # Production Nginx reverse proxy configs (nginx.conf, nginx.tls.conf)
├── scripts/                        # backup-db.sh, restore-db.sh, generate-prod-env.mjs, init-s3-bucket.mjs, load-benchmark.mjs, verify-live.mjs
├── docker-compose.yml              # Dev services: postgres:16, redis:7, mailpit, minio
├── docker-compose.prod.yml         # Production containerized stack (postgres, redis, minio, api, worker, web)
├── playwright.config.ts            # Playwright E2E configuration
├── pnpm-workspace.yaml             # Monorepo package globs (apps/*, packages/*)
└── package.json                    # Root scripts (dev, build, typecheck, test, test:e2e, db:*)
```

---

## 11. Running Tests

**Audience**: Developer

All commands below are verified in `package.json`, `apps/api/package.json`, `apps/web/package.json`, and `TESTING.md`. On Windows PowerShell, substitute `pnpm.cmd` for `pnpm` if needed.

| Test Suite | Command | What It Covers |
| --- | --- | --- |
| **Typecheck & Build** | `pnpm typecheck && pnpm build` | Type-checks `@elms/shared`, `@elms/api`, and `@elms/web` and compiles production bundles. |
| **API Unit Tests** | `pnpm --filter @elms/api test:unit` | Pure domain tests (`apps/api/tests/unit/`): Argon2id & password policy (`crypto.test.ts`), auth/RBAC/tenant middleware (`middleware.test.ts`), config rules (`phase2.config.test.ts`), leave calculation/proration/sandwich/DST (`phase3.engine.test.ts`), workflow state machine (`phase4.workflow.test.ts`), notification templates (`phase5.notifications.test.ts`), carry-forward/offboarding/CSV+XLSX parser (`phase6.lifecycle.test.ts`), report reconciliation (`phase7.reports.test.ts`), and Section 20 edge cases & S3 signed URLs (`phase8.section20.unit.test.ts`). |
| **API Integration & Concurrency Tests** | `pnpm --filter @elms/api test:integration` | Full Supertest + PostgreSQL + Redis suites (`apps/api/tests/integration/`): Phases 1–7 end-to-end API behavior, `prod-bootstrap.integration.test.ts`, and `phase8.security-concurrency.test.ts` (CSRF/refresh reuse revocation, lockout, DB immutability triggers, cross-tenant IDOR protection, simultaneous balance contention with `Promise.all`, `Idempotency-Key` replay, concurrent approver `409 Conflict`, and idempotent accruals). *Requires running PostgreSQL and Redis.* |
| **Playwright E2E Tests** | `pnpm test:e2e` | Chromium browser tests (`e2e/elms.spec.ts`): Employee applies leave with live preview -> Manager approves -> Notification verified -> Employee cancels future approved leave -> Reversal recorded; plus UI RBAC enforcement across roles. *(Auto-starts built API + Web preview via `playwright.config.ts`, so run `pnpm build` first.)* |
| **Playwright Against Live URL** | `$env:E2E_BASE_URL="https://elms-web.onrender.com"; pnpm.cmd test:e2e` | Runs the E2E suite against a deployed environment. |
| **Live Deployment Smoke Check** | `pnpm verify:live <url>` | Runs `scripts/verify-live.mjs` (HTML shell, `/health`, `/health/ready`, login + CSRF cookie rotation, dashboard, calculation preview, personal report, RBAC `403` check). |
| **Load & Stress Benchmarks** | `node scripts/load-benchmark.mjs` or `k6 run apps/api/tests/load/elms-stress.k6.js` | Concurrent HTTP benchmark against a running API instance (`API_BASE_URL`, `BENCH_CONCURRENCY`, `BENCH_REQUESTS`). |

---

## 12. API Overview

**Audience**: Developer

All REST endpoints are mounted under `/api/v1` (`apps/api/src/app.ts`) and return `{ success, data, meta? }` or `{ success: false, error: { code, message, details?, requestId } }`. Full interactive OpenAPI documentation is served in non-production (or when `ENABLE_SWAGGER=true`) at **`http://localhost:4000/api/v1/docs`**.

| Endpoint Group | Base Path & Key Methods | Purpose | Required Permission |
| --- | --- | --- | --- |
| **Health** | `GET /health`, `GET /health/ready` | Liveness and DB+Redis readiness probes | Public |
| **Authentication** | `GET /auth/csrf`, `POST /auth/register`, `POST /auth/verify-email`, `POST /auth/activate`, `POST /auth/login`, `POST /auth/mfa/verify`, `POST /auth/refresh`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET/POST /auth/sso/:provider/*` | Public auth lifecycle, CSRF issuance, MFA login, refresh rotation, SSO metadata hooks | Public |
| **Auth Session & MFA** | `POST /auth/logout`, `POST /auth/logout-all`, `GET /auth/me`, `GET/DELETE /auth/sessions/*`, `POST /auth/mfa/setup\|enable\|disable` | Profile/permissions, session management, TOTP MFA setup | Authenticated |
| **Organizations** | `GET /organizations/current`, `PATCH /organizations/current`, `GET/POST /organizations`, `GET/PATCH /organizations/settings` | Org details, multi-org admin, org security/leave/SMTP settings | Auth (`current` GET), `org:manage` (`PATCH`, `/`), `settings:manage` (`settings`) |
| **Org Structure** | `GET/POST/PATCH /admin/structure/departments\|designations\|locations\|employment-types` | Manage organizational hierarchy and reference data | `employee:read` (`GET`), `settings:manage` (`POST`/`PATCH`) |
| **Roles & RBAC** | `GET /roles/permissions`, `GET/POST /roles`, `PUT /roles/:id/permissions`, `PUT /roles/users/:id/roles` | Permission catalog, custom roles, permission matrix, user role assignment | `role:manage` |
| **Employees & Lifecycle** | `GET/POST/PATCH /employees/*`, `POST /employees/:id/transfer\|offboard\|rehire`, `GET /employees/:id/offboard-preview\|history\|balances`, `POST /employees/jobs/offboard-deactivate` | Directory, onboarding, effective-dated transfers, offboarding, rehiring, history | `employee:read`, `employee:write`, `employee:lifecycle`, `balance:read` |
| **Leave Types** | `GET /leave-types`, `GET/POST/PATCH /admin/leave-types/*`, `POST /admin/leave-types/seed-defaults` | Active leave types list and admin CRUD/seeding | Authenticated (`GET /leave-types`), `leave_type:manage` (admin) |
| **Calendars** | `GET /calendars/holidays\|personal\|team`, `GET/POST/PATCH /admin/working-calendars/*`, `GET/POST/PATCH/DELETE /admin/holiday-calendars/*` | Personal/team/holiday calendars, working shifts, CSV holiday import, assignments | Authenticated (`holidays`), `leave:read` (`personal`/`team`), `calendar:manage` (admin) |
| **Leave Policies** | `GET/POST/PATCH/PUT /admin/leave-policies/*`, `POST /admin/leave-policies/:id/versions/:versionId/activate`, `POST /admin/leave-policies/:id/assign` | Versioned leave policies, draft editing, activation, cohort assignment | `policy:manage` |
| **Workflows** | `GET/POST/PATCH /admin/workflows/*` | Single, sequential, parallel, and conditional approval workflow configuration | `policy:manage` |
| **Leave Applications** | `POST /leaves/calculate-preview`, `GET/POST/PATCH /leaves/*`, `POST /leaves/:id/submit\|withdraw\|cancel\|modify\|comments\|attachments`, `GET /leaves/:id/history\|attachments/:attachmentId/download` | Calculation preview, draft/submit (`Idempotency-Key`), withdraw, cancel, modify, private attachments | `leave:apply` (mutations), `leave:read` (reads/comments/download) |
| **Approvals & Delegations** | `GET /approvals/pending\|history\|team-overview\|modifications\|approvers`, `POST /approvals/:assignmentId/approve\|reject\|request-info\|reassign`, `POST /approvals/modifications/:requestId/approve\|reject`, `POST /approvals/jobs/escalate`, `GET/POST/PATCH/DELETE /approvals/delegations/*` | Approval queue, atomic decisions (`Idempotency-Key`), modifications, SLA escalation, delegations | `leave:approve`, `leave:reassign_approval`, `delegation:manage` |
| **Balances & Encashments** | `GET /balances/me\|employee/:employeeId\|ledger\|adjustments\|encashments\|encashments/export`, `POST /balances/adjustments\|encashments\|encashments/:id/approve\|reject`, `POST /balances/jobs/accrual\|year-end\|expiry` | Balance accounts, append-only ledger, adjustments (`Idempotency-Key`), encashment workflow, periodic jobs | `balance:read`, `balance:adjust`, `balance:encash_approve`, `policy:manage` (`accrual`) |
| **Notifications** | `GET/PATCH/POST /notifications/*`, `GET/PUT /notifications/preferences`, `GET/PUT /notifications/templates/:eventKey`, `GET /notifications/email-logs` | In-app inbox, unread count, user preferences, template overrides, email logs | Authenticated (inbox/prefs), `settings:manage` (templates & email logs) |
| **Dashboard** | `GET /dashboard/employee` | Employee dashboard summary, balances, recent leaves, upcoming holidays | Authenticated |
| **Bulk Imports/Exports** | `GET /imports/*`, `POST /imports/preview`, `POST /imports/confirm`, `GET /imports/templates/:importType`, `GET /imports/export/employees` | CSV/XLSX validation preview, duplicate detection, error CSV, commit, employee export | `import_export:execute` |
| **Reports & Exports** | `GET /reports/personal-statement\|utilization\|team-utilization\|department-summary\|absence-trends\|pending-approvals\|encashment`, `POST /reports/export`, `GET /reports/exports/:jobId/download` | Ledger-reconciled analytics reports and sync/async CSV & PDF exports | `report:read` |
| **Audit Logs** | `GET /audit-logs` | Read-only filterable audit log query (no update/delete endpoints exist) | `audit:read` |

---

## 13. Environment Variables

**Audience**: Developer

Validated at API startup by Zod (`apps/api/src/config/env.ts`). Missing or invalid variables cause the server to fail fast on boot. Never commit real production secrets; examples below are placeholders or local dev defaults from `.env.example` / `.env.production.example`.

### Backend (`apps/api/.env`)

| Variable | Required | Purpose | Example (Dev / Placeholder) |
| --- | :---: | --- | --- |
| `NODE_ENV` | Yes (default `development`) | Runtime mode (`development` \| `staging` \| `production` \| `test`) | `development` |
| `PORT` | Yes (default `4000`) | Express HTTP listen port | `4000` |
| `APP_URL` | Yes (default `http://localhost:5173`) | Allowed CORS/CSRF frontend origin and email link base | `http://localhost:5173` |
| `API_URL` | Yes (default `http://localhost:4000`) | Backend public base URL (CSP/CORS allowlist) | `http://localhost:4000` |
| `DATABASE_URL` | Yes | PostgreSQL connection URI | `postgresql://elms:elms_dev_password@127.0.0.1:55432/elms_dev?schema=public` |
| `REDIS_URL` | Yes (default `redis://localhost:6379`) | Redis URI for BullMQ queues | `redis://localhost:6379` |
| `JWT_ACCESS_SECRET` | Yes | Signing secret for access JWTs (min 32 chars) | `CHANGE_ME_AT_LEAST_32_CHARS_ACCESS_SECRET` |
| `JWT_REFRESH_SECRET` | Yes | Signing secret for refresh tokens (min 32 chars; must differ from access secret in prod) | `CHANGE_ME_AT_LEAST_32_CHARS_REFRESH_SECRET` |
| `JWT_ACCESS_TTL` | No (default `15m`) | Access token lifetime | `15m` |
| `JWT_REFRESH_TTL` | No (default `7d`) | Refresh token lifetime | `7d` |
| `COOKIE_SECRET` | Yes | Cookie & HMAC CSRF token signing secret (min 32 chars) | `CHANGE_ME_AT_LEAST_32_CHARS_COOKIE_SECRET` |
| `ENCRYPTION_KEY` | Yes | 64-hex-char (32-byte) AES-256-GCM key for MFA & SMTP secrets | `0000000000000000000000000000000000000000000000000000000000000000` |
| `PASSWORD_HASH_ALGO` | No (default `argon2id`) | Password hashing algorithm (`argon2id` \| `bcrypt`) | `argon2id` |
| `STORAGE_DRIVER` | Yes (default `local`) | File storage backend (`local` \| `s3`) | `local` |
| `LOCAL_UPLOAD_DIR` | No (default `./uploads`) | Local directory when `STORAGE_DRIVER=local` | `./uploads` |
| `S3_ENDPOINT` | If `STORAGE_DRIVER=s3` | S3 or MinIO endpoint URL | `http://localhost:9000` |
| `S3_BUCKET` | If `STORAGE_DRIVER=s3` | Private S3 bucket name | `elms-private` |
| `S3_REGION` | No (default `us-east-1`) | Bucket region | `us-east-1` |
| `S3_ACCESS_KEY_ID` | If `STORAGE_DRIVER=s3` | S3 access key ID | `CHANGE_ME_S3_ACCESS_KEY` |
| `S3_SECRET_ACCESS_KEY` | If `STORAGE_DRIVER=s3` | S3 secret access key | `CHANGE_ME_S3_SECRET_KEY` |
| `S3_FORCE_PATH_STYLE` | No (default `true`) | Use path-style S3 URLs (`true` for MinIO, `false` for AWS S3) | `true` |
| `S3_SIGNED_URL_TTL_SECONDS` | No (default `120`) | Presigned download URL TTL (`30`–`900` seconds) | `120` |
| `SMTP_HOST` | No (default `localhost`) | Default SMTP server host | `localhost` |
| `SMTP_PORT` | No (default `1025`) | Default SMTP port | `1025` |
| `SMTP_SECURE` | No (default `false`) | Use TLS (`true` for port 465) | `false` |
| `SMTP_USER` | No | Optional SMTP username | `CHANGE_ME_SMTP_USER` |
| `SMTP_PASS` | No | Optional SMTP password | `CHANGE_ME_SMTP_PASS` |
| `SMTP_FROM_NAME` | No (default `ELMS Notifications`) | Default sender display name | `ELMS Notifications` |
| `SMTP_FROM_EMAIL` | No (default `noreply@elms.local`) | Default sender email | `noreply@elms.local` |
| `MULTI_ORG_ENABLED` | No (default `true`) | Allow Super Admin `X-Organization-Id` context switching | `true` |
| `ALLOW_DEV_SEED` | No (default `false`) | Enables dev seed script (must be `false` in `production`) | `true` (dev) / `false` (prod) |
| `CSRF_ENABLED` | No (default `true`) | Enforces Origin/Referer & signed `X-CSRF-Token` validation | `true` |
| `ENABLE_SWAGGER` | No | Exposes `/api/v1/docs` (defaults to `true` non-prod, `false` prod) | `true` |
| `ENABLE_WORKERS` | No (default `true`) | Runs BullMQ workers in-process (`false` when running `worker.js`) | `true` |

### Frontend (`apps/web/.env`) & Production Bootstrap

| Variable | Required | Purpose | Example |
| --- | :---: | --- | --- |
| `VITE_API_BASE_URL` | Yes | Base URL for API requests from the React app | `http://localhost:4000/api/v1` |
| `VITE_APP_NAME` | No (default `ELMS`) | Application display title | `ELMS` |
| `BOOTSTRAP_ORG_*` & `BOOTSTRAP_ADMIN_*` | For `db:bootstrap:prod` | Initial org name/slug/code/timezone & Super Admin email/name/password (`>= 12` chars) | See `DEPLOYMENT.md` |

---

## 14. Troubleshooting

**Audience**: Developer & HR Admin

1. **Docker Compose fails to connect (`open //./pipe/dockerDesktopLinuxEngine` or `docker_engine`)**
   - *Cause*: Docker Desktop is not running or its Windows service is stopped.
   - *Fix*: Start Docker Desktop and wait until the engine status is green, then run `docker compose up -d`.

2. **Database connection refused or wrong port (`55432` vs `5432`)**
   - *Cause*: `docker-compose.yml` maps PostgreSQL to host port **`55432`** (to avoid colliding with a native local PostgreSQL on `5432`), and `apps/api/.env` expects `127.0.0.1:55432`.
   - *Fix*: Confirm `elms-postgres` is healthy (`docker compose ps`) and verify `DATABASE_URL` in `apps/api/.env` points to `127.0.0.1:55432/elms_dev`.

3. **Prisma migration, `ENOENT`, or modified-migration checksum errors**
   - *Cause*: Prisma client was not generated after `pnpm install`, migrations have not run yet, or an existing dev volume has earlier migration checksums after migration SQL was updated (`The migration ... was modified after it was applied`).
   - *Fix*: Run `pnpm db:generate` followed by `pnpm db:migrate` (and `pnpm db:seed` for dev data). In a disposable local development database experiencing checksum drift, run `pnpm --filter @elms/api exec prisma migrate reset --force` to reset and re-apply all migrations cleanly.

4. **Windows PowerShell blocks `pnpm` (`running scripts is disabled on this system`)**
   - *Cause*: Windows PowerShell execution policy restricts `.ps1` shims (`pnpm.ps1`).
   - *Fix*: Run `pnpm.cmd` instead of `pnpm` (for example, `pnpm.cmd dev` or `pnpm.cmd db:seed`).

5. **Emails not arriving in Mailpit / `email_logs` shows `FAILED`**
   - *Cause*: Mailpit (`elms-mailpit` on ports `1025`/`8025`) or Redis (`elms-redis` on `6379`) is stopped, or Org SMTP Override is misconfigured under **Settings**.
   - *Fix*: Check `docker compose ps`, verify `http://localhost:8025` is reachable, check `Notifications -> Email Delivery Logs` for `lastError`, and confirm `SMTP_HOST=localhost` and `SMTP_PORT=1025` in `apps/api/.env` (or disable **Enable Org SMTP Override** in **Settings**).

6. **Account Locked (`423 ACCOUNT_LOCKED`) when signing in**
   - *Cause*: Reaching `maxFailedLogins` (default `5` failed password attempts) locks the account for `lockoutDurationMinutes` (default `15` minutes).
   - *Fix*: Wait 15 minutes for `lockedUntil` to expire, or reset the password via `/forgot-password` + `/reset-password` (which clears `failedLoginCount` and `lockedUntil`).

7. **API returns `403 CSRF validation failed` or `400 Idempotency-Key header is required`**
   - *Cause*: State-changing cookie-authenticated calls (e.g., `/auth/refresh`) require `X-CSRF-Token` matching the `elms_csrf` cookie and an allowed `Origin`/`Referer` (`APP_URL`/`API_URL`). Leave submissions, approvals, and balance adjustments require an `Idempotency-Key` header (8–180 chars).
   - *Fix*: Call `GET /api/v1/auth/csrf` first and pass `X-CSRF-Token`, ensure `APP_URL` matches your browser URL, and send a unique UUID in `Idempotency-Key` for mutations.

8. **Attachment upload rejected or submission blocked (`ATTACHMENT_REQUIRED`)**
   - *Cause*: Leave types such as `SICK` (`>= 3` days), `MATERNITY`, `PATERNITY`, `ADOPTION`, `STUDY`, and `MEDICAL` require a supporting file. Uploads only allow `.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp` up to **5 MB** and validate **file magic bytes** (renaming a `.txt` to `.pdf` will fail).
   - *Fix*: Upload a genuine PDF/image under 5 MB in the **Apply Leave** form before clicking **Submit Leave Request** (the UI automatically saves as draft, uploads the file, and submits).

9. **Cannot approve a team member's leave or cannot cancel an ongoing leave directly**
   - *Cause*: Self-approval is strictly blocked (`403`), even for Super Admins/HR Admins. Cancelling an approved leave whose `startDate <= today` (in the employee's timezone) cannot cancel immediately—it transitions to `CANCELLATION_PENDING_APPROVAL` and waits for approver review.
   - *Fix*: Have the assigned manager/HR approver review the request (or use **Reassign** as HR/Super Admin if the approver is unavailable), and wait for approver confirmation on ongoing/past leave cancellations.

10. **Probation employee sees `PROBATION_INELIGIBLE` on Annual Leave**
    - *Cause*: In the seeded `STANDARD` policy (`apps/api/prisma/seed.ts`), `ANNUAL` sets `probationEligible: false`, so employees with `PROBATION` status (e.g., `EMP-0005` Liam OConnor) cannot apply for Annual Leave.
    - *Fix*: Use `CASUAL`, `SICK`, `WFH`, or `UNPAID` during probation, or have HR update employment status to `ACTIVE` after confirmation.

---

## 15. Known Limitations and Next Steps

**Audience**: Developer & HR Admin

### Verified Gaps & Limitations in the Current Codebase

1. **Forgot-Password Email Dispatch**: `POST /auth/forgot-password` (`apps/api/src/modules/auth/auth.service.ts`) generates a `PASSWORD_RESET` token and returns `devResetToken` in non-production JSON responses (shown on `/forgot-password`), but does **not** dispatch an email via `notification-engine`. In production, an email dispatch step must be wired before relying on self-service password resets.
2. **SSO (SAML 2.0 / OIDC) Endpoints Are Hooks**: `GET /auth/sso/:provider/login` and `POST /auth/sso/:provider/callback` (`apps/api/src/modules/auth/auth.controller.ts`) return provider configuration metadata and `callback_hook_ready` status rather than executing a full SAML/OIDC IdP handshake.
3. **UI Coverage Gaps for Existing Backend Capabilities**:
   - **Draft Editing**: The backend supports `PATCH /leaves/:id` for updating `DRAFT` leaves, but **My Leave** (`MyLeavesPage.tsx`) only allows uploading attachments and submitting drafts (no form to edit dates/reason on an existing draft).
   - **Hourly Modification Inputs**: The **Modify Approved Leave** modal tracks `startTime`/`endTime` in state but does not render `<input type="time">` fields when `startHalf === 'HOURLY'`.
   - **Policy Fields**: `PoliciesPage.tsx` does not expose UI inputs for `minDuration`, `advanceNoticeDays`, `probationEligible`, `maxNegativeBalance`, `leaveYearType`, `leaveYearStartMonth`, or `encashmentRule.minBalanceToRetain` (hardcoded `0` on save).
   - **Org Settings**: `OrgSettingsPage.tsx` does not render a field for `leaveYearStartMonth` (needed when switching `Leave Year Type` to `FINANCIAL`), nor a "Test SMTP" button.
   - **Delegation Scoping**: `DelegationsPage.tsx` does not expose a UI selector for `scopeJson.leaveTypeIds` (leave-type-specific delegations).
   - **Roles & Employees**: `RolesPage.tsx` edits role permissions and creates custom roles, but there is no UI form to assign roles to specific users (`PUT /roles/users/:id/roles`). `EmployeesPage.tsx` onboarding modal omits `phone`, `employmentStatus`, `workScheduleId`, and `holidayCalendarId` inputs, and there is no "Resend Invite" button.
   - **Org Structure**: `OrgStructurePage.tsx` supports listing and creating departments, designations, locations, and employment types, but not editing or toggling active status in the UI.
   - **Audit Logs & Reports Pagination**: `AuditLogsPage.tsx` does not show `oldValuesJson`/`newValuesJson`/`reason` details; `ReportsPage.tsx` lacks pagination controls on the `Pending & SLA`, `Carry-Forward & Encashment`, and `Export Jobs` tabs; `AdminBalancesPage.tsx` lacks pagination on `Encashment Requests` and gates `/admin/balances` strictly on `balance:adjust` (blocking `balance:encash_approve`-only custom roles from the UI route).
   - **Profile Self-Service**: `ProfileSecurityPage.tsx` is read-only for profile fields (`PATCH /employees/:id` allows `SELF` updates to `preferredName`, `personalEmail`, and `phone` via API, but no edit form is rendered) and has no self-service "Change Password" form.

### Live Verification Summary & Items Marked `NOT VERIFIED`

- **Verified in This Session**:
  - **Typecheck & Backend Unit Tests**: `pnpm typecheck` exited `0` (`@elms/shared`, `@elms/api`, `@elms/web`); `pnpm --filter @elms/api test:unit` passed all 9 suites (37 tests).
  - **Clean Dev Stack Setup (Section 3)**: `docker compose up -d` started `elms-postgres` (`55432`), `elms-redis` (`6379`), `elms-mailpit` (`1025`/`8025`), and `elms-minio` (`9000`/`9001`). After resetting dev schema drift via `prisma migrate reset --force --skip-seed`, `pnpm db:migrate` applied all 9 SQL migrations cleanly and `pnpm db:seed` seeded `Acme Enterprise Corp`.
  - **Runtime & Infrastructure Endpoints**: `pnpm dev` booted Vite (`http://localhost:5173`), Express API (`http://localhost:4000`), and all 3 BullMQ workers (`reports.export`, `Approval SLA`, `notifications.email`). Verified `200 OK` on `/api/v1/health`, `/api/v1/health/ready`, `/api/v1/docs/` (Swagger UI), `http://localhost:8025` (Mailpit), and `http://localhost:9001` (MinIO Console).
  - **Seeded Account Logins & Role Menus (Sections 4–6)**: Verified in headless Chromium (via `playwright-core`) that all 5 seeded accounts (`superadmin@acme.local`, `hradmin@acme.local`, `manager@acme.local`, `employee@acme.local`, `finance.employee@acme.local`) sign in with `ElmsDev@2026!`, load `Overview` with zero page errors, expose the exact role-scoped sidebar items documented above, and sign out cleanly back to `/login`.
  - **Mermaid Diagrams & PDF Export**: All 12 Mermaid diagrams (10 fenced blocks in this guide plus `docs/diagrams/er-diagram.mmd` and `docs/diagrams/architecture.mmd`) passed `mermaid.parse()` and `mermaid.render()`, and `docs/USER_GUIDE.pdf` exported cleanly.
- **`NOT VERIFIED` (Not Executed Live in This Session)**:
  - `pnpm --filter @elms/api test:integration` (full Postgres/Redis integration & Phase 8 concurrency suite) — documented from repo scripts and `TESTING.md`.
  - `pnpm test:e2e` (`e2e/elms.spec.ts`), `pnpm verify:live`, and `scripts/load-benchmark.mjs` / k6 benchmarks — documented from repo source/configs.
  - `docker-compose.prod.yml`, `nginx/`, and `pnpm --filter @elms/api db:bootstrap:prod` against a production environment — documented from files read.
  - Live SMTP delivery to Mailpit during interactive UI workflows (onboarding invite, leave approval) and `STORAGE_DRIVER=s3` MinIO object round-trip — documented from `apps/api/src/` implementation and `.env.example`.
  - Interactive Chrome DevTools MCP browser attach (`DevToolsActivePort` was not enabled on host Chrome); headless Playwright Chromium was used instead for live browser login and UI verification.
