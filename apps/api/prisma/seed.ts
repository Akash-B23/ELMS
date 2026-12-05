import 'dotenv/config';
import { PrismaClient, DataScope, EmploymentStatus, AccountStatus, RelationshipType } from '@prisma/client';
import * as argon2 from 'argon2';
import { PERMISSIONS, SYSTEM_ROLES } from '@elms/shared';

const prisma = new PrismaClient();

const PERMISSION_CATALOG: Array<{ code: string; module: string; description: string }> = [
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

async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.ALLOW_DEV_SEED === 'false') {
    throw new Error('Development seed script must never run in production.');
  }

  console.log('Seeding ELMS development database...');

  // 1. Seed global permission catalog
  const permissionMap = new Map<string, string>();
  for (const perm of PERMISSION_CATALOG) {
    const record = await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: perm,
    });
    permissionMap.set(perm.code, record.id);
  }

  // 2. Seed sample organization (PRD Section 29)
  const org = await prisma.organization.upsert({
    where: { slug: 'acme-enterprise' },
    update: {},
    create: {
      name: 'Acme Enterprise Corp',
      slug: 'acme-enterprise',
      code: 'ACME',
      defaultTimezone: 'America/New_York',
      multiOrgEnabled: true,
    },
  });

  await prisma.organizationSettings.upsert({
    where: { organizationId: org.id },
    update: {},
    create: {
      organizationId: org.id,
      selfRegistrationEnabled: false,
      allowEmployeeIdLogin: true,
    },
  });

  // 3. Seed 6 PRD departments
  const deptSpecs = [
    { code: 'HR', name: 'Human Resources' },
    { code: 'ENG', name: 'Engineering' },
    { code: 'FIN', name: 'Finance' },
    { code: 'OPS', name: 'Operations' },
    { code: 'SLS', name: 'Sales' },
    { code: 'MKT', name: 'Marketing' },
  ];
  const deptMap = new Map<string, string>();
  for (const d of deptSpecs) {
    const rec = await prisma.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: d.code } },
      update: { name: d.name },
      create: { organizationId: org.id, code: d.code, name: d.name },
    });
    deptMap.set(d.code, rec.id);
  }

  // 4. Designations, Locations, Employment Types
  const designations = [
    { code: 'VP', name: 'Vice President', level: 5 },
    { code: 'HR_MGR', name: 'HR Manager', level: 4 },
    { code: 'ENG_MGR', name: 'Engineering Manager', level: 4 },
    { code: 'SWE', name: 'Software Engineer', level: 2 },
    { code: 'ANALYST', name: 'Business Analyst', level: 2 },
  ];
  const desigMap = new Map<string, string>();
  for (const d of designations) {
    const rec = await prisma.designation.upsert({
      where: { organizationId_code: { organizationId: org.id, code: d.code } },
      update: { name: d.name, level: d.level },
      create: { organizationId: org.id, ...d },
    });
    desigMap.set(d.code, rec.id);
  }

  const hq = await prisma.location.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'NYC-HQ' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'NYC-HQ',
      name: 'New York Headquarters',
      country: 'United States',
      state: 'NY',
      city: 'New York',
      timezone: 'America/New_York',
    },
  });

  const empTypes = [
    { code: 'PERMANENT', name: 'Permanent' },
    { code: 'CONTRACT', name: 'Contract' },
    { code: 'PROBATION', name: 'Probation' },
    { code: 'INTERN', name: 'Intern' },
    { code: 'PART_TIME', name: 'Part-Time' },
  ];
  const empTypeMap = new Map<string, string>();
  for (const et of empTypes) {
    const rec = await prisma.employmentType.upsert({
      where: { organizationId_code: { organizationId: org.id, code: et.code } },
      update: { name: et.name },
      create: { organizationId: org.id, ...et },
    });
    empTypeMap.set(et.code, rec.id);
  }

  // 5. System Roles & Role Permissions
  const roleDefinitions: Record<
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

  const roleMap = new Map<string, string>();
  for (const [code, def] of Object.entries(roleDefinitions)) {
    const role = await prisma.role.upsert({
      where: { organizationId_code: { organizationId: org.id, code } },
      update: { name: def.name, description: def.description, isSystem: true },
      create: {
        organizationId: org.id,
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
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: { scope },
        create: { roleId: role.id, permissionId: permId, scope },
      });
    }
  }

  // 6. Demo Users & Employees (Dev only — documented in README.md)
  const devPasswordHash = await argon2.hash('ElmsDev@2026!', { type: argon2.argon2id });

  const demoUsers = [
    {
      email: 'superadmin@acme.local',
      empCode: 'EMP-0001',
      name: 'Alex Morgan',
      dept: 'OPS',
      desig: 'VP',
      empType: 'PERMANENT',
      status: EmploymentStatus.ACTIVE,
      roles: [SYSTEM_ROLES.SUPER_ADMIN],
    },
    {
      email: 'hradmin@acme.local',
      empCode: 'EMP-0002',
      name: 'Priya Nair',
      dept: 'HR',
      desig: 'HR_MGR',
      empType: 'PERMANENT',
      status: EmploymentStatus.ACTIVE,
      roles: [SYSTEM_ROLES.HR_ADMIN, SYSTEM_ROLES.EMPLOYEE],
    },
    {
      email: 'manager@acme.local',
      empCode: 'EMP-0003',
      name: 'Marcus Chen',
      dept: 'ENG',
      desig: 'ENG_MGR',
      empType: 'PERMANENT',
      status: EmploymentStatus.ACTIVE,
      roles: [SYSTEM_ROLES.MANAGER, SYSTEM_ROLES.EMPLOYEE],
    },
    {
      email: 'employee@acme.local',
      empCode: 'EMP-0004',
      name: 'Sofia Patel',
      dept: 'ENG',
      desig: 'SWE',
      empType: 'PERMANENT',
      status: EmploymentStatus.ACTIVE,
      roles: [SYSTEM_ROLES.EMPLOYEE],
    },
    {
      email: 'finance.employee@acme.local',
      empCode: 'EMP-0005',
      name: 'Liam OConnor',
      dept: 'FIN',
      desig: 'ANALYST',
      empType: 'PROBATION',
      status: EmploymentStatus.PROBATION,
      roles: [SYSTEM_ROLES.EMPLOYEE],
    },
  ];

  const profileByCode = new Map<string, string>();

  for (const u of demoUsers) {
    const user = await prisma.user.upsert({
      where: { organizationId_officialEmail: { organizationId: org.id, officialEmail: u.email } },
      update: {
        employeeCodeLogin: u.empCode,
        status: AccountStatus.ACTIVE,
      },
      create: {
        organizationId: org.id,
        officialEmail: u.email,
        employeeCodeLogin: u.empCode,
        passwordHash: devPasswordHash,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const profile = await prisma.employeeProfile.upsert({
      where: { organizationId_employeeId: { organizationId: org.id, employeeId: u.empCode } },
      update: { legalName: u.name },
      create: {
        organizationId: org.id,
        userId: user.id,
        employeeId: u.empCode,
        legalName: u.name,
        preferredName: u.name.split(' ')[0],
        officialEmail: u.email,
        joiningDate: new Date('2025-01-15'),
        employmentStatus: u.status,
        employmentTypeId: empTypeMap.get(u.empType)!,
        departmentId: deptMap.get(u.dept)!,
        designationId: desigMap.get(u.desig)!,
        locationId: hq.id,
        country: 'United States',
        timezone: 'America/New_York',
      },
    });
    profileByCode.set(u.empCode, profile.id);

    for (const rCode of u.roles) {
      const roleId = roleMap.get(rCode);
      if (!roleId) continue;
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId } },
        update: {},
        create: { organizationId: org.id, userId: user.id, roleId },
      });
    }
  }

  // Reporting relationships: EMP-0004 -> EMP-0003 (Marcus Chen), EMP-0003 -> EMP-0001
  const sofiaId = profileByCode.get('EMP-0004');
  const marcusId = profileByCode.get('EMP-0003');
  const alexId = profileByCode.get('EMP-0001');
  if (sofiaId && marcusId) {
    const existing = await prisma.reportingRelationship.findFirst({
      where: { organizationId: org.id, employeeId: sofiaId, relationshipType: RelationshipType.PRIMARY },
    });
    if (!existing) {
      await prisma.reportingRelationship.create({
        data: {
          organizationId: org.id,
          employeeId: sofiaId,
          managerId: marcusId,
          relationshipType: RelationshipType.PRIMARY,
          effectiveFrom: new Date('2025-01-15'),
        },
      });
    }
  }
  if (marcusId && alexId) {
    const existing = await prisma.reportingRelationship.findFirst({
      where: { organizationId: org.id, employeeId: marcusId, relationshipType: RelationshipType.PRIMARY },
    });
    if (!existing) {
      await prisma.reportingRelationship.create({
        data: {
          organizationId: org.id,
          employeeId: marcusId,
          managerId: alexId,
          relationshipType: RelationshipType.PRIMARY,
          effectiveFrom: new Date('2025-01-15'),
        },
      });
    }
  }

  console.log('Seed completed for organization:', org.name);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
