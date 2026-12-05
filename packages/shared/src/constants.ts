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
