# ELMS Database Schema Specification

All tables reside in PostgreSQL and are managed via **Prisma ORM** (`apps/api/prisma/schema.prisma`).
- **Primary Keys**: `UUID` (`@id @default(uuid())`).
- **Timestamps**: `created_at` (`TIMESTAMPTZ`), `updated_at` (`TIMESTAMPTZ`).
- **Multi-Tenancy**: Every tenant-owned entity carries `organization_id` (`UUID NOT NULL`) indexed as the leading column in composite queries.
- **Soft Deletion**: `deleted_at` (`TIMESTAMPTZ?`) on master/reference records; transactional ledgers and audit logs are **never** deleted.

---

## 1. Entity Groups (39+ Core Entities)

### A. Organization & Identity
1. `organizations` — Tenant root (`id`, `name`, `slug`, `code`, `status`, `multi_org_enabled`, `default_timezone`, `created_at`).
2. `organization_settings` — Org-scoped settings: password policy, lockout thresholds, self-registration toggle, financial/leave year start, pending-balance strategy, SMTP override, data retention days.
3. `users` — Auth principal (`id`, `organization_id`, `official_email`, `employee_code_login`, `password_hash`, `mfa_enabled`, `mfa_secret_encrypted`, `sso_provider`, `sso_subject`, `status`, `email_verified_at`, `failed_login_count`, `locked_until`, `last_login_at`). Unique `(organization_id, official_email)`.
4. `user_sessions` — Refresh token family tracking (`id`, `user_id`, `organization_id`, `refresh_token_hash`, `family_id`, `ip_address`, `user_agent`, `expires_at`, `revoked_at`).
5. `verification_tokens` — Hashed single-use tokens (`id`, `organization_id`, `user_id`, `purpose` (`INVITE_ACTIVATION|EMAIL_VERIFICATION|PASSWORD_RESET`), `token_hash`, `expires_at`, `used_at`).
6. `login_attempts` — Security log (`id`, `organization_id`, `email_attempted`, `user_id?`, `success`, `failure_reason`, `ip_address`, `user_agent`, `created_at`).
6. `departments` — (`id`, `organization_id`, `name`, `code`, `parent_department_id?`, `head_employee_id?`, `is_active`, `deleted_at`).
7. `designations` — (`id`, `organization_id`, `name`, `code`, `level`, `is_active`, `deleted_at`).
8. `locations` — (`id`, `organization_id`, `name`, `code`, `country`, `state`, `city`, `timezone`, `is_active`, `deleted_at`).
9. `employment_types` — (`id`, `organization_id`, `name`, `code` e.g. `PERMANENT|CONTRACT|TEMPORARY|PROBATION|INTERN|CONSULTANT|PART_TIME`, `is_active`).
10. `employee_profiles` — (`id`, `organization_id`, `user_id`, `employee_id`, `legal_name`, `preferred_name?`, `profile_photo_key?`, `official_email`, `personal_email?`, `phone?`, `joining_date`, `probation_end_date?`, `confirmation_date?`, `last_working_date?`, `employment_status` (`ACTIVE|PROBATION|NOTICE|SUSPENDED|TERMINATED|RESIGNED`), `employment_type_id`, `department_id`, `designation_id`, `location_id`, `country`, `timezone`, `work_schedule_id`, `holiday_calendar_id`, `deleted_at`). Unique `(organization_id, employee_id)`.
11. `reporting_relationships` — (`id`, `organization_id`, `employee_id`, `manager_id`, `relationship_type` (`PRIMARY|SECONDARY`), `effective_from`, `effective_to?`).
12. `employee_employment_history` — Effective-dated immutable timeline of department, designation, location, manager, employment type, status, and policy transfers (`id`, `organization_id`, `employee_id`, `change_type`, `effective_date`, `old_snapshot_json`, `new_snapshot_json`, `reason`, `changed_by`).
13. `roles` — (`id`, `organization_id`, `name`, `code`, `is_system`, `description`).
14. `permissions` — Global catalog (`id`, `code`, `module`, `description`).
15. `role_permissions` — (`role_id`, `permission_id`, `scope` (`SELF|TEAM|DEPARTMENT|LOCATION|ORGANIZATION`)).
16. `user_roles` — (`id`, `organization_id`, `user_id`, `role_id`, `scope_override?`, `assigned_by`, `created_at`).

### B. Leave Configuration & Calendars
17. `working_calendars` — (`id`, `organization_id`, `name`, `schedule_type` (`MON_FRI|MON_SAT|CUSTOM|ROTATING`), `hours_per_day`, `is_default`, `is_active`).
18. `working_calendar_days` — (`id`, `working_calendar_id`, `day_of_week` 0–6 or cycle day, `is_working`, `start_time?`, `end_time?`, `break_minutes`, `is_half_day?`).
19. `holiday_calendars` — (`id`, `organization_id`, `name`, `year`, `location_id?`, `is_default`, `is_active`).
20. `holidays` — (`id`, `organization_id`, `holiday_calendar_id`, `name`, `date`, `holiday_type` (`PUBLIC|REGIONAL|COMPANY|OPTIONAL|RESTRICTED`), `is_half_day`, `description?`). Unique `(holiday_calendar_id, date, name)`.
21. `leave_types` — (`id`, `organization_id`, `code`, `name`, `description`, `display_color`, `category` (`LEAVE|WFH`), `is_paid`, `is_active`, `allow_half_day`, `allow_hourly`, `allow_negative_balance`, `allow_backdated`, `attachment_required`, `attachment_threshold_days?`, `effective_from`, `effective_to?`). Unique `(organization_id, code)`.
22. `leave_policies` — (`id`, `organization_id`, `name`, `code`, `description`, `is_active`).
23. `leave_policy_versions` — Effective-dated version (`id`, `organization_id`, `policy_id`, `version_number`, `effective_from`, `effective_to?`, `leave_year_type` (`CALENDAR|FINANCIAL`), `leave_year_start_month`, `pending_strategy` (`RESERVE_ON_SUBMIT|DEDUCT_ON_APPROVAL`), `eligibility_rules_json`, `status` (`DRAFT|ACTIVE|ARCHIVED`)).
24. `leave_policy_leave_types` — Config per leave type inside a policy version (`id`, `policy_version_id`, `leave_type_id`, `annual_entitlement`, `min_duration`, `max_duration`, `max_consecutive_days`, `advance_notice_days`, `booking_horizon_days`, `probation_eligible`, `max_negative_balance`, `backdate_limit_days`, `sandwich_rule_json`, `approval_workflow_id?`).
25. `leave_entitlements` — (`id`, `organization_id`, `policy_leave_type_id`, `employment_type_id?`, `tenure_min_months?`, `tenure_max_months?`, `entitlement_days`).
26. `leave_accrual_rules` — (`id`, `policy_leave_type_id`, `frequency` (`FRONT_LOADED|MONTHLY|QUARTERLY|DAILY|CUSTOM`), `accrual_day`, `proration_method` (`NONE|DAILY_PRO_RATA|MONTHLY_CUTOFF`), `joining_cutoff_day?`, `rounding_mode` (`NONE|NEAREST_HALF|FLOOR_HALF|CEIL_HALF|NEAREST_QUARTER`)).
27. `leave_carry_forward_rules` — (`id`, `policy_leave_type_id`, `enabled`, `max_carry_forward_days`, `expiry_months?`, `expiry_date_rule?`, `consumption_priority` (`CARRY_FORWARD_FIRST|CURRENT_FIRST`)).
28. `leave_encashment_rules` — (`id`, `policy_leave_type_id`, `enabled`, `min_balance_to_retain`, `max_encashment_days`, `requires_hr_approval`).
29. `employee_leave_policies` — Effective-dated assignment (`id`, `organization_id`, `employee_id`, `policy_id`, `effective_from`, `effective_to?`, `assigned_by`).

### C. Leave Balances & Transactions
30. `leave_balance_accounts` — Materialized summary per `(organization_id, employee_id, leave_type_id, leave_year)` (`id`, `organization_id`, `employee_id`, `leave_type_id`, `leave_year`, `opening_balance`, `accrued`, `carry_forward`, `adjusted`, `pending_reserved`, `consumed`, `expired`, `encashed`, `available_balance`, `version`). Unique `(organization_id, employee_id, leave_type_id, leave_year)`.
31. `leave_balance_transactions` — **Append-only ledger** (`id`, `organization_id`, `balance_account_id`, `employee_id`, `leave_type_id`, `leave_application_id?`, `tx_type` (`OPENING|ACCRUAL|CARRY_FORWARD|ADJUSTMENT|RESERVE|RELEASE|CONSUME|EXPIRY|ENCASHMENT|REVERSAL`), `amount` (Decimal 8,3), `balance_after`, `period_key?`, `idempotency_key`, `reversed_transaction_id?`, `reason`, `actor_id`, `created_at`). Unique `(organization_id, idempotency_key)`.
32. `leave_adjustments` — Explicit HR adjustment requests/records with reason & audit reference (`id`, `organization_id`, `employee_id`, `leave_type_id`, `leave_year`, `adjustment_type`, `amount`, `reason`, `ledger_tx_id`, `reversed_transaction_id?`, `actor_id`, `created_at`).
32b. `leave_encashment_requests` — Encashment workflow & payroll export tracking (`id`, `organization_id`, `employee_id`, `leave_type_id`, `leave_year`, `days_requested`, `days_approved?`, `status`, `reason`, `reviewed_by?`, `review_comment?`, `reviewed_at?`, `ledger_tx_id?`, `exported_at?`, `payroll_batch_ref?`).
33. `leave_applications` — (`id`, `organization_id`, `reference_number`, `employee_id`, `leave_type_id`, `policy_version_id`, `policy_snapshot_json`, `workflow_snapshot_json`, `start_date`, `end_date`, `start_half` (`FULL|FIRST_HALF|SECOND_HALF|HOURLY`), `end_half`, `start_time?`, `end_time?`, `timezone`, `calendar_days`, `working_days`, `weekend_days`, `holiday_days`, `sandwich_days`, `requested_units`, `deductible_units`, `reason`, `handover_person_id?`, `handover_notes?`, `contact_details?`, `status` (15-state enum), `current_step`, `idempotency_key`, `submitted_at`, `created_at`, `updated_at`). Unique `(organization_id, reference_number)` and `(organization_id, idempotency_key)`.
34. `leave_application_days` — Day-by-day breakdown (`id`, `leave_application_id`, `date`, `day_type` (`WORKING|WEEKEND|HOLIDAY|SANDWICH`), `unit_value`, `is_half_day`, `hours?`).
35. `leave_attachments` — (`id`, `organization_id`, `leave_application_id`, `file_name`, `mime_type`, `size_bytes`, `storage_key`, `uploaded_by`, `created_at`).
36. `leave_application_comments` — (`id`, `organization_id`, `leave_application_id`, `author_id`, `visibility` (`ALL|APPROVERS_HR`), `body`, `created_at`).
37. `leave_application_history` — Immutable state transition log (`id`, `organization_id`, `leave_application_id`, `from_status?`, `to_status`, `actor_id`, `approval_step?`, `comment?`, `created_at`).
38. `leave_cancellation_requests` — (`id`, `organization_id`, `leave_application_id`, `requested_by`, `reason`, `status`, `reviewed_by?`, `reviewed_at?`, `created_at`).
39. `leave_modification_requests` — (`id`, `organization_id`, `leave_application_id`, `original_snapshot_json`, `proposed_changes_json`, `reason`, `status`, `reviewed_by?`, `reviewed_at?`, `created_at`).

### D. Approval Workflows & Notifications
40. `approval_workflows` — (`id`, `organization_id`, `name`, `code`, `routing_rules_json`, `is_active`).
41. `approval_workflow_steps` — (`id`, `workflow_id`, `step_order`, `mode` (`SEQUENTIAL|PARALLEL`), `approver_type` (`REPORTING_MANAGER|SECONDARY_MANAGER|DEPARTMENT_HEAD|HR_ADMIN|SPECIFIC_USER|ROLE`), `approver_ref_id?`, `condition_json?`, `sla_hours?`, `escalation_target_type?`, `escalation_target_id?`, `allow_auto_approve_on_timeout`).
42. `approval_assignments` — (`id`, `organization_id`, `leave_application_id`, `step_order`, `assigned_approver_id`, `delegated_from_id?`, `status` (`PENDING|APPROVED|REJECTED|DELEGATED|ESCALATED|REASSIGNED|CANCELLED`), `due_at?`, `acted_at?`).
43. `approval_actions` — (`id`, `organization_id`, `assignment_id`, `leave_application_id`, `actor_id`, `action` (`APPROVE|REJECT|REQUEST_INFO|DELEGATE|ESCALATE|REASSIGN`), `comment?`, `created_at`).
44. `approval_delegations` — (`id`, `organization_id`, `delegator_id`, `delegate_id`, `start_date`, `end_date`, `scope_json`, `is_active`, `created_by`).
45. `approval_escalations` — (`id`, `organization_id`, `assignment_id`, `escalated_from_id`, `escalated_to_id`, `reason`, `created_at`).
46. `notification_templates` — (`id`, `organization_id`, `event_key`, `channel` (`EMAIL|IN_APP`), `subject_template`, `body_template`, `is_mandatory`, `is_active`).
47. `notifications` — In-app notifications (`id`, `organization_id`, `user_id`, `event_key`, `title`, `body`, `entity_type?`, `entity_id?`, `is_read`, `read_at?`, `created_at`).
48. `email_logs` — (`id`, `organization_id`, `recipient_email`, `event_key`, `dedupe_key`, `status` (`QUEUED|SENT|FAILED`), `attempts`, `provider_message_id?`, `last_error?`, `sent_at?`, `created_at`). Unique `(organization_id, dedupe_key)`.
49. `notification_preferences` — (`id`, `organization_id`, `user_id`, `event_key`, `email_enabled`, `in_app_enabled`).
50. `scheduled_jobs` — Execution tracking for accrual/expiry/SLA jobs (`id`, `organization_id`, `job_type`, `period_key`, `status`, `started_at`, `finished_at?`, `summary_json`).

### E. Administration, Imports/Exports & Audit
51. `audit_logs` — Append-only (`id`, `organization_id`, `actor_id?`, `action`, `entity_type`, `entity_id`, `old_values_json?`, `new_values_json?`, `reason?`, `ip_address?`, `user_agent?`, `request_id?`, `created_at`).
52. `import_jobs` — (`id`, `organization_id`, `import_type` (`EMPLOYEES|OPENING_BALANCES|HOLIDAYS|EMPLOYEE_UPDATES`), `file_name`, `status`, `total_rows`, `valid_rows`, `failed_rows`, `created_by`, `created_at`).
53. `import_errors` — (`id`, `import_job_id`, `row_number`, `field?`, `error_message`, `raw_row_json`).
54. `export_jobs` — (`id`, `organization_id`, `report_type`, `format` (`CSV|PDF`), `scope`, `filters_json`, `status` (`PENDING|PROCESSING|COMPLETED|FAILED`), `file_name?`, `mime_type?`, `size_bytes?`, `storage_key?`, `row_count?`, `error_message?`, `created_by`, `completed_at?`, `created_at`).
55. `integration_configurations` — Future HRMS/Payroll/SSO/Webhook endpoints (`id`, `organization_id`, `provider`, `config_encrypted`, `is_active`).

---

## 2. Indexing & Concurrency Highlights

- **Composite Tenant Indexes**: `(organization_id, status)`, `(organization_id, status, start_date, end_date)`, `(organization_id, employee_id, start_date, end_date)`, `(organization_id, created_at DESC)`, `(organization_id, deleted_at, employment_status)`, `(organization_id, leave_year, leave_type_id)`.
- **Append-Only Immutability**: PostgreSQL `BEFORE UPDATE` triggers (`trg_audit_logs_prevent_update`, `trg_leave_balance_transactions_prevent_update`) enforce row immutability at the database layer.
- **Overlap Detection**: Partial/filtered queries on `leave_applications` where `status NOT IN ('REJECTED','CANCELLED','REVOKED','EXPIRED','WITHDRAWN','DRAFT')` and `daterange` overlap.
- **Ledger Locking**: Acquire `SELECT * FROM leave_balance_accounts WHERE id = $1 FOR UPDATE` inside `prisma.$transaction` before reading available balance and inserting into `leave_balance_transactions`.
