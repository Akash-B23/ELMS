import { DataScope, type Prisma } from '@prisma/client';
import { PERMISSIONS, SYSTEM_ROLES } from '@elms/shared';

export const PERMISSION_CATALOG: Array<{ code: string; module: string; description: string }> = [
  { code: PERMISSIONS.ORG_MANAGE, module: 'organization', description: 'Manage organizations and tenant settings' },
  { code: PERMISSIONS.SETTINGS_MANAGE, module: 'settings', description: 'Manage organization settings' },
  { code: PERMISSIONS.ROLE_MANAGE, module: 'rbac', description: 'Manage roles and permissions' },
  { code: PERMISSIONS.EMPLOYEE_READ, module: 'employees', description: 'View employee directory and profiles' },
  { code: PERMISSIONS.EMPLOYEE_WRITE, module: 'employees', description: 'Create and update employee profiles' },
  { code: PERMISSIONS.EMPLOYEE_LIFECYCLE, module: 'employees', description: 'Onboard, transfer, offboard, and rehire employees' },
  { code: PERMISSIONS.LEAVE_TYPE_MANAGE, module: 'configuration', description: 'Manage leave types' },
  { code: PERMISSIONS.POLICY_MANAGE, module: 'configuration', description: 'Manage leave policies and assignments' },
  { code: PERMISSIONS.CALENDAR_MANAGE, module: 'configuration', description: 'Manage holiday and working calendars' },
  { code: PERMISSIONS.LEAVE_APPLY, module: 'leaves', description: 'Apply, withdraw, modify, and cancel own leave' },
  { code: PERMISSIONS.LEAVE_READ, module: 'leaves', description: 'View leave applications within scope' },
  { code: PERMISSIONS.LEAVE_READ_SENSITIVE_REASON, module: 'leaves', description: 'View sensitive leave reasons and attachments' },
  { code: PERMISSIONS.LEAVE_APPROVE, module: 'approvals', description: 'Approve, reject, or request info on leave applications' },
  { code: PERMISSIONS.LEAVE_REASSIGN_APPROVAL, module: 'approvals', description: 'Reassign pending approvals' },
  { code: PERMISSIONS.DELEGATION_MANAGE, module: 'approvals', description: 'Manage approval delegations' },
  { code: PERMISSIONS.BALANCE_READ, module: 'balances', description: 'View leave balances and ledger entries' },
  { code: PERMISSIONS.BALANCE_ADJUST, module: 'balances', description: 'Create HR balance adjustments and reversals' },
  { code: PERMISSIONS.BALANCE_ENCASH_APPROVE, module: 'balances', description: 'Approve leave encashment' },
  { code: PERMISSIONS.REPORT_READ, module: 'reports', description: 'View analytics and reports' },
  { code: PERMISSIONS.IMPORT_EXPORT_EXECUTE, module: 'imports', description: 'Execute bulk imports and exports' },
  { code: PERMISSIONS.AUDIT_READ, module: 'audit', description: 'Read immutable audit logs' },
];

export const SYSTEM_ROLE_DEFINITIONS: Record<
  string,
  { name: string; description: string; permissions: Array<[string, DataScope]> }
> = {
  [SYSTEM_ROLES.SUPER_ADMIN]: {
    name: 'Super Administrator',
    description: 'Full system and organization configuration access',
    permissions: PERMISSION_CATALOG.map((p) => [
      p.code,
      p.code === PERMISSIONS.LEAVE_APPLY ? DataScope.SELF : DataScope.ORGANIZATION,
    ]),
  },
  [SYSTEM_ROLES.HR_ADMIN]: {
    name: 'HR Administrator',
    description: 'HR administration, employee lifecycle, policies, and reports',
    permissions: [
      [PERMISSIONS.SETTINGS_MANAGE, DataScope.ORGANIZATION],
      [PERMISSIONS.EMPLOYEE_READ, DataScope.ORGANIZATION],
      [PERMISSIONS.EMPLOYEE_WRITE, DataScope.ORGANIZATION],
      [PERMISSIONS.EMPLOYEE_LIFECYCLE, DataScope.ORGANIZATION],
      [PERMISSIONS.LEAVE_TYPE_MANAGE, DataScope.ORGANIZATION],
      [PERMISSIONS.POLICY_MANAGE, DataScope.ORGANIZATION],
      [PERMISSIONS.CALENDAR_MANAGE, DataScope.ORGANIZATION],
      [PERMISSIONS.LEAVE_APPLY, DataScope.SELF],
      [PERMISSIONS.LEAVE_READ, DataScope.ORGANIZATION],
      [PERMISSIONS.LEAVE_READ_SENSITIVE_REASON, DataScope.ORGANIZATION],
      [PERMISSIONS.LEAVE_APPROVE, DataScope.ORGANIZATION],
      [PERMISSIONS.LEAVE_REASSIGN_APPROVAL, DataScope.ORGANIZATION],
      [PERMISSIONS.BALANCE_READ, DataScope.ORGANIZATION],
      [PERMISSIONS.BALANCE_ADJUST, DataScope.ORGANIZATION],
      [PERMISSIONS.BALANCE_ENCASH_APPROVE, DataScope.ORGANIZATION],
      [PERMISSIONS.REPORT_READ, DataScope.ORGANIZATION],
      [PERMISSIONS.IMPORT_EXPORT_EXECUTE, DataScope.ORGANIZATION],
    ],
  },
  [SYSTEM_ROLES.MANAGER]: {
    name: 'Manager / Approver',
    description: 'Team oversight and leave approval permissions',
    permissions: [
      [PERMISSIONS.EMPLOYEE_READ, DataScope.TEAM],
      [PERMISSIONS.LEAVE_APPLY, DataScope.SELF],
      [PERMISSIONS.LEAVE_READ, DataScope.TEAM],
      [PERMISSIONS.LEAVE_APPROVE, DataScope.TEAM],
      [PERMISSIONS.DELEGATION_MANAGE, DataScope.SELF],
      [PERMISSIONS.BALANCE_READ, DataScope.TEAM],
      [PERMISSIONS.REPORT_READ, DataScope.TEAM],
    ],
  },
  [SYSTEM_ROLES.EMPLOYEE]: {
    name: 'Employee',
    description: 'Standard self-service leave and profile permissions',
    permissions: [
      [PERMISSIONS.EMPLOYEE_READ, DataScope.SELF],
      [PERMISSIONS.EMPLOYEE_WRITE, DataScope.SELF],
      [PERMISSIONS.LEAVE_APPLY, DataScope.SELF],
      [PERMISSIONS.LEAVE_READ, DataScope.SELF],
      [PERMISSIONS.LEAVE_READ_SENSITIVE_REASON, DataScope.SELF],
      [PERMISSIONS.BALANCE_READ, DataScope.SELF],
      [PERMISSIONS.REPORT_READ, DataScope.SELF],
    ],
  },
};

export async function seedRbacCatalogAndOrgRoles(
  db: Prisma.TransactionClient,
  organizationId: string,
): Promise<Map<string, string>> {
  const permissionMap = new Map<string, string>();
  for (const perm of PERMISSION_CATALOG) {
    const record = await db.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: perm,
    });
    permissionMap.set(perm.code, record.id);
  }

  const roleMap = new Map<string, string>();
  for (const [code, def] of Object.entries(SYSTEM_ROLE_DEFINITIONS)) {
    const role = await db.role.upsert({
      where: { organizationId_code: { organizationId, code } },
      update: { name: def.name, description: def.description, isSystem: true },
      create: {
        organizationId,
        code,
        name: def.name,
        description: def.description,
        isSystem: true,
      },
    });
    roleMap.set(code, role.id);

    for (const [permCode, scope] of def.permissions) {
      const permId = permissionMap.get(permCode);
      if (!permId) continue;
      await db.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: { scope },
        create: { roleId: role.id, permissionId: permId, scope },
      });
    }
  }

  return roleMap;
}
