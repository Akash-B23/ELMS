# ELMS Role-Based Access Control (RBAC) Matrix

Backend authorization is enforced via `requirePermission(permissionCode)` **plus** data-scope evaluation (`SELF`, `TEAM`, `DEPARTMENT`, `LOCATION`, `ORGANIZATION`). Frontend menu hiding is purely UX and never replaces backend enforcement.

## 1. System Roles & Default Scopes

| Role Code | Display Name | Default Data Scope | Summary |
| --- | --- | --- | --- |
| `SUPER_ADMIN` | Super Administrator | `ORGANIZATION` (and multi-org if enabled) | Full system, org, security, role/permission, integration & audited correction access |
| `HR_ADMIN` | HR Administrator | `ORGANIZATION` (or assigned `LOCATION`/`DEPARTMENT`) | Employee lifecycle, policies, leave types, calendars, balances, adjustments, bulk imports, reports |
| `MANAGER` | Manager / Approver | `TEAM` (direct + secondary reports; optional sub-tree) | View team directory/calendar/balances, approve/reject/request-info, delegate, team reports |
| `EMPLOYEE` | Employee | `SELF` | Own profile (permitted fields), dashboard, balances, apply/modify/cancel/withdraw leave, personal reports |
| `CUSTOM_*` | Custom Roles | Configurable per permission | e.g., `DEPT_HEAD`, `HRBP`, `REGIONAL_ADMIN`, `FINANCE_ADMIN`, `AUDITOR` |

---

## 2. Granular Permission Matrix

Legend: `ORG` = Organization, `LOC/DEPT` = Scoped Location/Department, `TEAM` = Direct/Secondary Reports, `SELF` = Own Records, `—` = Denied.

| Permission Code | Super Admin | HR Admin | Manager | Employee | Auditor (Custom Example) | Finance Admin (Custom Example) |
| --- | --- | --- | --- | --- | --- | --- |
| `org:manage` | ORG | — | — | — | — | — |
| `settings:manage` | ORG | ORG (HR subset) | — | — | — | — |
| `role:manage` | ORG | — | — | — | — | — |
| `employee:read` | ORG | ORG / LOC | TEAM | SELF | ORG (masked PII) | ORG (limited) |
| `employee:write` | ORG | ORG / LOC | — | SELF (contact/photo) | — | — |
| `employee:lifecycle` | ORG | ORG / LOC | — | — | — | — |
| `leave_type:manage` | ORG | ORG | — | — | — | — |
| `policy:manage` | ORG | ORG | — | — | — | — |
| `calendar:manage` | ORG | ORG | — | — | — | — |
| `leave:apply` | SELF | SELF | SELF | SELF | SELF | SELF |
| `leave:read` | ORG | ORG | TEAM | SELF | ORG | — |
| `leave:read_sensitive_reason` | ORG | ORG | TEAM (if allowed) | SELF | — (unless enabled) | — |
| `leave:approve` | ORG (override) | ORG (HR step) | TEAM | — | — | — |
| `leave:reassign_approval` | ORG | ORG | — | — | — | — |
| `delegation:manage` | ORG | ORG | SELF (own) | — | — | — |
| `balance:read` | ORG | ORG | TEAM | SELF | ORG | ORG |
| `balance:adjust` | ORG | ORG | — | — | — | — |
| `balance:encash_approve` | ORG | ORG | — | — | — | ORG (payroll export) |
| `report:read` | ORG | ORG | TEAM | SELF | ORG | ORG (encashment/LOP) |
| `import_export:execute` | ORG | ORG | — | — | — | ORG (export) |
| `audit:read` | ORG | — (or read-only) | — | — | ORG | — |

## 3. Sensitive Visibility Rules

- **Team Calendars**: Managers and authorized team views see *employee name, dates, leave type category (or generic "On Leave" if privacy mode enabled)*; private reasons and medical attachments are restricted to `SELF`, assigned approvers (if permitted), and `HR_ADMIN`/`SUPER_ADMIN`.
- **Self-Approval Prevention**: Even if a user holds `MANAGER` or `HR_ADMIN` + `leave:approve`, the Approval Engine strictly blocks approving or rejecting their own `leave_application`.
