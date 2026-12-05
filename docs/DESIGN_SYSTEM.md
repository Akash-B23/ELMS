# ELMS UI/UX Design System

Built with **React + TypeScript + Vite + Tailwind CSS + shadcn/ui + Recharts**.

## 1. Visual Language & Tokens

- **Aesthetic**: Clean, high-trust enterprise SaaS (neutral slate surfaces, crisp 1px borders, high-contrast typography, accessible WCAG AA contrast).
- **Typography**: `Inter` (UI) + `JetBrains Mono` (reference numbers, ledger amounts, IDs, dates).
- **Semantic Status Colors**:
  - `APPROVED` / `ACTIVE` -> Emerald
  - `PENDING_*` / `CANCELLATION_REQUESTED` -> Amber
  - `REJECTED` / `REVOKED` / `TERMINATED` -> Rose
  - `DRAFT` / `WITHDRAWN` / `EXPIRED` -> Slate
  - `SUBMITTED` / `INFO` -> Sky / Indigo
- **Leave Type Color Badges**: Driven by `leave_types.display_color` from backend configuration.

## 2. Responsive Application Shell

- **Desktop**:
  - Collapsible left sidebar (grouped by role permissions).
  - Top bar: Breadcrumbs, Organization indicator (when multi-org), Global Quick Action (`Apply Leave`), Notification Bell (live unread count + popover), User Profile menu (Profile, Delegations, Security/MFA, Logout).
  - Main content container (`max-w-7xl`, structured spacing).
- **Mobile**:
  - Slide-over navigation drawer, touch-friendly form controls (`min-h-10`), responsive card stacks replacing dense tables below `md`.

## 3. Role-Scoped Navigation Structure

- **Employee**: Dashboard, Apply Leave, My Leave, Leave Balance, Holiday Calendar, Notifications, Profile.
- **Manager**: Employee items + Team Overview, Pending Approvals, Team Calendar, Team History, Team Reports.
- **HR / Admin**: Dashboard, Employees, Leave Applications, Leave Types, Policies, Workflows, Holidays & Work Calendars, Balances & Adjustments, Bulk Import/Export, Reports, Notifications, Audit Logs (if authorized), Settings.

## 4. Mandatory Component & State Standards

- **Four States Everywhere**: Every page, card, chart, and table implements:
  1. `Loading`: Skeleton placeholders matching layout geometry.
  2. `Empty`: Clear message + contextual primary CTA (e.g., "No leave requests yet — Apply for leave").
  3. `Success`: Real backend data, formatted dates in user/org timezone.
  4. `Error`: User-friendly error banner with retry trigger.
- **DataTable Standard**: Reusable TanStack/shadcn `DataTable` backed strictly by server-side `page`, `limit`, `sortBy`, `sortOrder`, `search`, and filter chips.
- **Destructive Confirmations**: Modal confirmation with impact summary (and mandatory reason textarea where required by audit/business rules).
- **Calculation Preview Panel**: Live side-by-side/inline breakdown on the Apply Leave form showing calendar days, working days, weekends, holidays, sandwich days, and projected balance before submission.
