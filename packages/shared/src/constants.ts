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

export const NOTIFICATION_CHANNELS = ['EMAIL', 'IN_APP'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const EMAIL_DELIVERY_STATUSES = ['QUEUED', 'SENT', 'FAILED'] as const;
export type EmailDeliveryStatus = (typeof EMAIL_DELIVERY_STATUSES)[number];

export const LEAVE_CHANGE_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export type LeaveChangeRequestStatus = (typeof LEAVE_CHANGE_REQUEST_STATUSES)[number];

export const NOTIFICATION_EVENTS = {
  LEAVE_SUBMITTED: 'LEAVE_SUBMITTED',
  APPROVAL_REQUIRED: 'APPROVAL_REQUIRED',
  LEAVE_APPROVED: 'LEAVE_APPROVED',
  LEAVE_REJECTED: 'LEAVE_REJECTED',
  LEAVE_INFO_REQUESTED: 'LEAVE_INFO_REQUESTED',
  LEAVE_WITHDRAWN: 'LEAVE_WITHDRAWN',
  LEAVE_CANCELLED: 'LEAVE_CANCELLED',
  CANCELLATION_REQUESTED: 'CANCELLATION_REQUESTED',
  CANCELLATION_DECISION: 'CANCELLATION_DECISION',
  MODIFICATION_REQUESTED: 'MODIFICATION_REQUESTED',
  MODIFICATION_DECISION: 'MODIFICATION_DECISION',
  APPROVAL_ESCALATED: 'APPROVAL_ESCALATED',
  DELEGATION_UPDATED: 'DELEGATION_UPDATED',
  BALANCE_ADJUSTED: 'BALANCE_ADJUSTED',
  ENCASHMENT_DECISION: 'ENCASHMENT_DECISION',
  SECURITY_ALERT: 'SECURITY_ALERT',
} as const;

export type NotificationEventKey = (typeof NOTIFICATION_EVENTS)[keyof typeof NOTIFICATION_EVENTS];

export const MANDATORY_NOTIFICATION_EVENTS: NotificationEventKey[] = [
  NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
  NOTIFICATION_EVENTS.LEAVE_APPROVED,
  NOTIFICATION_EVENTS.LEAVE_REJECTED,
  NOTIFICATION_EVENTS.CANCELLATION_DECISION,
  NOTIFICATION_EVENTS.MODIFICATION_DECISION,
  NOTIFICATION_EVENTS.APPROVAL_ESCALATED,
  NOTIFICATION_EVENTS.BALANCE_ADJUSTED,
  NOTIFICATION_EVENTS.ENCASHMENT_DECISION,
  NOTIFICATION_EVENTS.SECURITY_ALERT,
];

export const NOTIFICATION_EVENT_CATALOG: Array<{
  eventKey: NotificationEventKey;
  label: string;
  description: string;
  isMandatory: boolean;
}> = [
  {
    eventKey: NOTIFICATION_EVENTS.SECURITY_ALERT,
    label: 'Security & Account Alerts',
    description: 'Password changes, MFA updates, lockouts, and invitation/activation notices.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
    label: 'Approval Action Required',
    description: 'New leave, cancellation, or modification requests awaiting your approval.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.APPROVAL_ESCALATED,
    label: 'SLA Escalation Alerts',
    description: 'Overdue approval SLA escalation alerts.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.LEAVE_APPROVED,
    label: 'Leave Approved',
    description: 'Final approval confirmation for your leave applications.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.LEAVE_REJECTED,
    label: 'Leave Rejected',
    description: 'Rejection decision and reason for your leave applications.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.CANCELLATION_DECISION,
    label: 'Cancellation Decision',
    description: 'Outcome of your leave cancellation requests and balance restoration.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.MODIFICATION_DECISION,
    label: 'Modification Decision',
    description: 'Outcome of your leave modification requests.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.LEAVE_SUBMITTED,
    label: 'Leave Submission Confirmation',
    description: 'Confirmation receipt when your leave request is submitted.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.LEAVE_INFO_REQUESTED,
    label: 'Information Requests & Comments',
    description: 'Clarification questions and comments from approvers or HR.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.LEAVE_WITHDRAWN,
    label: 'Leave Withdrawn',
    description: 'Notice when a pending request assigned to you is withdrawn.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.LEAVE_CANCELLED,
    label: 'Leave Cancelled',
    description: 'Notice when an approved leave in your team is cancelled.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.CANCELLATION_REQUESTED,
    label: 'Cancellation Requests',
    description: 'Notice when an employee requests cancellation of an ongoing/past leave.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.MODIFICATION_REQUESTED,
    label: 'Modification Requests',
    description: 'Notice when an employee requests changes to an approved leave.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.DELEGATION_UPDATED,
    label: 'Delegation Assignments',
    description: 'Notice when approval authority is delegated to or from you.',
    isMandatory: false,
  },
  {
    eventKey: NOTIFICATION_EVENTS.BALANCE_ADJUSTED,
    label: 'Balance Adjustments',
    description: 'Notice when HR adjusts or reverses your leave balance.',
    isMandatory: true,
  },
  {
    eventKey: NOTIFICATION_EVENTS.ENCASHMENT_DECISION,
    label: 'Encashment Decisions',
    description: 'Outcome of leave encashment requests.',
    isMandatory: true,
  },
];

export const LEAVE_ADJUSTMENT_TYPES = ['CREDIT', 'DEBIT', 'REVERSAL'] as const;
export type LeaveAdjustmentType = (typeof LEAVE_ADJUSTMENT_TYPES)[number];

export const ENCASHMENT_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPORTED'] as const;
export type EncashmentStatus = (typeof ENCASHMENT_STATUSES)[number];

export const IMPORT_TYPES = ['EMPLOYEES', 'OPENING_BALANCES', 'HOLIDAYS', 'EMPLOYEE_UPDATES'] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];

export const IMPORT_JOB_STATUSES = ['PREVIEWED', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED'] as const;
export type ImportJobStatus = (typeof IMPORT_JOB_STATUSES)[number];

export const OFFBOARD_TERMINATION_TYPES = ['RESIGNED', 'TERMINATED'] as const;
export type OffboardTerminationType = (typeof OFFBOARD_TERMINATION_TYPES)[number];

export const EXPORT_FORMATS = ['CSV', 'PDF'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_JOB_STATUSES = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] as const;
export type ExportJobStatus = (typeof EXPORT_JOB_STATUSES)[number];

export const EXPORT_REPORT_TYPES = [
  'UTILIZATION',
  'TEAM_UTILIZATION',
  'DEPARTMENT_SUMMARY',
  'ABSENCE_TRENDS',
  'PENDING_APPROVALS',
  'ENCASHMENT',
  'PERSONAL_STATEMENT',
] as const;
export type ExportReportType = (typeof EXPORT_REPORT_TYPES)[number];
