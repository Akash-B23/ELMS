export const SYSTEM_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  HR_ADMIN: 'HR_ADMIN',
  MANAGER: 'MANAGER',
  EMPLOYEE: 'EMPLOYEE',
} as const;

export type SystemRoleCode = (typeof SYSTEM_ROLES)[keyof typeof SYSTEM_ROLES];

export const DATA_SCOPES = ['SELF', 'TEAM', 'DEPARTMENT', 'LOCATION', 'ORGANIZATION'] as const;
export type DataScope = (typeof DATA_SCOPES)[number];

export const PERMISSIONS = {
  ORG_MANAGE: 'org:manage',
  SETTINGS_MANAGE: 'settings:manage',
  ROLE_MANAGE: 'role:manage',
  EMPLOYEE_READ: 'employee:read',
  EMPLOYEE_WRITE: 'employee:write',
  EMPLOYEE_LIFECYCLE: 'employee:lifecycle',
  LEAVE_TYPE_MANAGE: 'leave_type:manage',
  POLICY_MANAGE: 'policy:manage',
  CALENDAR_MANAGE: 'calendar:manage',
  LEAVE_APPLY: 'leave:apply',
  LEAVE_READ: 'leave:read',
  LEAVE_READ_SENSITIVE_REASON: 'leave:read_sensitive_reason',
  LEAVE_APPROVE: 'leave:approve',
  LEAVE_REASSIGN_APPROVAL: 'leave:reassign_approval',
  DELEGATION_MANAGE: 'delegation:manage',
  BALANCE_READ: 'balance:read',
  BALANCE_ADJUST: 'balance:adjust',
  BALANCE_ENCASH_APPROVE: 'balance:encash_approve',
  REPORT_READ: 'report:read',
  IMPORT_EXPORT_EXECUTE: 'import_export:execute',
  AUDIT_READ: 'audit:read',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const EMPLOYMENT_STATUSES = [
  'ACTIVE',
  'PROBATION',
  'NOTICE',
  'SUSPENDED',
  'TERMINATED',
  'RESIGNED',
] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const ACCOUNT_STATUSES = [
  'PENDING_INVITE',
  'PENDING_APPROVAL',
  'ACTIVE',
  'LOCKED',
  'DEACTIVATED',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  MFA_REQUIRED: 'MFA_REQUIRED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  DUPLICATE_RECORD: 'DUPLICATE_RECORD',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  BUSINESS_RULE_VIOLATION: 'BUSINESS_RULE_VIOLATION',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const LEAVE_CATEGORIES = ['LEAVE', 'WFH'] as const;
export type LeaveCategory = (typeof LEAVE_CATEGORIES)[number];

export const SCHEDULE_TYPES = ['MON_FRI', 'MON_SAT', 'CUSTOM', 'ROTATING'] as const;
export type ScheduleType = (typeof SCHEDULE_TYPES)[number];

export const HOLIDAY_TYPES = ['PUBLIC', 'REGIONAL', 'COMPANY', 'OPTIONAL', 'RESTRICTED'] as const;
export type HolidayType = (typeof HOLIDAY_TYPES)[number];

export const ACCRUAL_FREQUENCIES = ['FRONT_LOADED', 'MONTHLY', 'QUARTERLY', 'DAILY', 'CUSTOM'] as const;
export type AccrualFrequency = (typeof ACCRUAL_FREQUENCIES)[number];

export const PRORATION_METHODS = ['NONE', 'DAILY_PRO_RATA', 'MONTHLY_CUTOFF'] as const;
export type ProrationMethod = (typeof PRORATION_METHODS)[number];

export const ROUNDING_MODES = [
  'NONE',
  'NEAREST_HALF',
  'FLOOR_HALF',
  'CEIL_HALF',
  'NEAREST_QUARTER',
] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

export const SANDWICH_MODES = [
  'DISABLED',
  'INTERVENING_WEEKENDS_ONLY',
  'INTERVENING_ALL_NON_WORKING',
] as const;
export type SandwichMode = (typeof SANDWICH_MODES)[number];

export const CONSUMPTION_PRIORITIES = ['CARRY_FORWARD_FIRST', 'CURRENT_FIRST'] as const;
export type ConsumptionPriority = (typeof CONSUMPTION_PRIORITIES)[number];

export const POLICY_VERSION_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED'] as const;
export type PolicyVersionStatus = (typeof POLICY_VERSION_STATUSES)[number];

export const LEAVE_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PENDING_APPROVAL',
  'PENDING_HR_REVIEW',
  'PENDING_MANAGER_APPROVAL',
  'PENDING_ADDITIONAL_APPROVAL',
  'APPROVED',
  'PARTIALLY_APPROVED',
  'REJECTED',
  'CANCELLED',
  'CANCELLATION_REQUESTED',
  'CANCELLATION_PENDING_APPROVAL',
  'REVOKED',
  'EXPIRED',
  'WITHDRAWN',
] as const;
export type LeaveApplicationStatus = (typeof LEAVE_APPLICATION_STATUSES)[number];

export const TERMINAL_OR_INACTIVE_LEAVE_STATUSES = [
  'DRAFT',
  'REJECTED',
  'CANCELLED',
  'REVOKED',
  'EXPIRED',
  'WITHDRAWN',
] as const;

export const HALF_DAY_SESSIONS = ['FULL', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY'] as const;
export type HalfDaySession = (typeof HALF_DAY_SESSIONS)[number];

export const DAY_CLASSIFICATIONS = ['WORKING', 'WEEKEND', 'HOLIDAY', 'SANDWICH'] as const;
export type DayClassification = (typeof DAY_CLASSIFICATIONS)[number];

export const LEDGER_TX_TYPES = [
  'OPENING',
  'ACCRUAL',
  'CARRY_FORWARD',
  'ADJUSTMENT',
  'RESERVE',
  'RELEASE',
  'CONSUME',
  'EXPIRY',
  'ENCASHMENT',
  'REVERSAL',
] as const;
export type LedgerTxType = (typeof LEDGER_TX_TYPES)[number];

export const PENDING_STRATEGIES = ['RESERVE_ON_SUBMIT', 'DEDUCT_ON_APPROVAL'] as const;
export type PendingStrategy = (typeof PENDING_STRATEGIES)[number];

export const LEAVE_YEAR_TYPES = ['CALENDAR', 'FINANCIAL'] as const;
export type LeaveYearType = (typeof LEAVE_YEAR_TYPES)[number];

export const APPROVAL_MODES = ['SEQUENTIAL', 'PARALLEL'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const APPROVER_TYPES = [
  'REPORTING_MANAGER',
  'SECONDARY_MANAGER',
  'DEPARTMENT_HEAD',
  'HR_ADMIN',
  'SPECIFIC_USER',
  'ROLE',
] as const;
export type ApproverType = (typeof APPROVER_TYPES)[number];

export const APPROVAL_ASSIGNMENT_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'DELEGATED',
  'ESCALATED',
  'REASSIGNED',
  'CANCELLED',
] as const;
export type ApprovalAssignmentStatus = (typeof APPROVAL_ASSIGNMENT_STATUSES)[number];

export const APPROVAL_ACTION_TYPES = [
  'APPROVE',
  'REJECT',
  'REQUEST_INFO',
  'DELEGATE',
  'ESCALATE',
  'REASSIGN',
] as const;
export type ApprovalActionType = (typeof APPROVAL_ACTION_TYPES)[number];

export const COMMENT_VISIBILITIES = ['ALL', 'APPROVERS_HR'] as const;
export type CommentVisibility = (typeof COMMENT_VISIBILITIES)[number];
