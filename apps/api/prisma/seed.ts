import 'dotenv/config';
import {
  PrismaClient,
  DataScope,
  EmploymentStatus,
  AccountStatus,
  RelationshipType,
  ScheduleType,
  HolidayType,
  PolicyVersionStatus,
  AccrualFrequency,
  ProrationMethod,
  RoundingMode,
  ConsumptionPriority,
  LedgerTxType,
  ApprovalMode,
  ApproverType,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { PERMISSIONS, SYSTEM_ROLES } from '@elms/shared';
import { DEFAULT_LEAVE_TYPES } from '../src/modules/leave-types/leave-types.defaults.js';
import { postLedgerTransaction } from '../src/engines/balance-ledger/ledger.service.js';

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

  // 7. Phase 2 Seed: Working Calendars, Holiday Calendar, 17 Default Leave Types, Standard Policy
  const monFriCal = await prisma.workingCalendar.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'STD-MON-FRI' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'STD-MON-FRI',
      name: 'Standard Monday–Friday (9–6)',
      scheduleType: ScheduleType.MON_FRI,
      hoursPerDay: 8.0,
      cycleLengthDays: 7,
      isDefault: true,
      days: {
        create: [
          { dayIndex: 0, isWorking: false, breakMinutes: 0 },
          { dayIndex: 1, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 2, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 3, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 4, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 5, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 6, isWorking: false, breakMinutes: 0 },
        ],
      },
    },
  });

  await prisma.workingCalendar.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'ALT-MON-SAT' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'ALT-MON-SAT',
      name: 'Monday–Saturday Operations',
      scheduleType: ScheduleType.MON_SAT,
      hoursPerDay: 8.0,
      cycleLengthDays: 7,
      isDefault: false,
      days: {
        create: [
          { dayIndex: 0, isWorking: false, breakMinutes: 0 },
          { dayIndex: 1, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 2, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 3, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 4, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 5, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60 },
          { dayIndex: 6, isWorking: true, startTime: '09:00', endTime: '13:00', breakMinutes: 0, isHalfDay: true },
        ],
      },
    },
  });

  const usHolidayCal = await prisma.holidayCalendar.upsert({
    where: { organizationId_code_year: { organizationId: org.id, code: 'US-2026', year: 2026 } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'US-2026',
      name: 'US Public Holidays 2026',
      year: 2026,
      locationId: hq.id,
      isDefault: true,
    },
  });

  const sampleHolidays = [
    { name: "New Year's Day", date: '2026-01-01', holidayType: HolidayType.PUBLIC },
    { name: 'Memorial Day', date: '2026-05-25', holidayType: HolidayType.PUBLIC },
    { name: 'Independence Day (Observed)', date: '2026-07-03', holidayType: HolidayType.PUBLIC },
    { name: 'Labor Day', date: '2026-09-07', holidayType: HolidayType.PUBLIC },
    { name: 'Thanksgiving Day', date: '2026-11-26', holidayType: HolidayType.PUBLIC },
    { name: 'Christmas Day', date: '2026-12-25', holidayType: HolidayType.PUBLIC },
  ];
  for (const h of sampleHolidays) {
    const hDate = new Date(`${h.date}T00:00:00.000Z`);
    await prisma.holiday.upsert({
      where: {
        holidayCalendarId_date_name: {
          holidayCalendarId: usHolidayCal.id,
          date: hDate,
          name: h.name,
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        holidayCalendarId: usHolidayCal.id,
        name: h.name,
        date: hDate,
        holidayType: h.holidayType,
      },
    });
  }

  const leaveTypeMap = new Map<string, string>();
  for (const tpl of DEFAULT_LEAVE_TYPES) {
    const lt = await prisma.leaveType.upsert({
      where: { organizationId_code: { organizationId: org.id, code: tpl.code } },
      update: {},
      create: {
        organizationId: org.id,
        ...tpl,
        effectiveFrom: new Date('2026-01-01'),
      },
    });
    leaveTypeMap.set(tpl.code, lt.id);
  }

  const stdPolicy = await prisma.leavePolicy.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'STANDARD' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'STANDARD',
      name: 'Standard Global Employee Policy',
      description: 'Default policy for full-time permanent and probationary staff',
    },
  });

  const existingV1 = await prisma.leavePolicyVersion.findUnique({
    where: { policyId_versionNumber: { policyId: stdPolicy.id, versionNumber: 1 } },
  });
  if (!existingV1) {
    const v1 = await prisma.leavePolicyVersion.create({
      data: {
        organizationId: org.id,
        policyId: stdPolicy.id,
        versionNumber: 1,
        effectiveFrom: new Date('2026-01-01'),
        leaveYearType: 'CALENDAR',
        leaveYearStartMonth: 1,
        pendingStrategy: 'RESERVE_ON_SUBMIT',
        status: PolicyVersionStatus.ACTIVE,
      },
    });

    const stdConfigs = [
      {
        code: 'ANNUAL',
        annualEntitlement: 20,
        minDuration: 0.5,
        advanceNoticeDays: 3,
        probationEligible: false,
        frequency: AccrualFrequency.MONTHLY,
        proration: ProrationMethod.DAILY_PRO_RATA,
        cfEnabled: true,
        cfMax: 5,
        encEnabled: true,
        encMax: 5,
      },
      {
        code: 'CASUAL',
        annualEntitlement: 8,
        minDuration: 0.5,
        advanceNoticeDays: 0,
        probationEligible: true,
        frequency: AccrualFrequency.FRONT_LOADED,
        proration: ProrationMethod.MONTHLY_CUTOFF,
        cfEnabled: false,
        cfMax: 0,
        encEnabled: false,
        encMax: 0,
      },
      {
        code: 'SICK',
        annualEntitlement: 10,
        minDuration: 0.5,
        advanceNoticeDays: 0,
        probationEligible: true,
        frequency: AccrualFrequency.FRONT_LOADED,
        proration: ProrationMethod.DAILY_PRO_RATA,
        cfEnabled: false,
        cfMax: 0,
        encEnabled: false,
        encMax: 0,
      },
      {
        code: 'UNPAID',
        annualEntitlement: 0,
        minDuration: 0.5,
        advanceNoticeDays: 0,
        probationEligible: true,
        frequency: AccrualFrequency.FRONT_LOADED,
        proration: ProrationMethod.NONE,
        cfEnabled: false,
        cfMax: 0,
        encEnabled: false,
        encMax: 0,
      },
      {
        code: 'WFH',
        annualEntitlement: 24,
        minDuration: 0.5,
        advanceNoticeDays: 0,
        probationEligible: true,
        frequency: AccrualFrequency.MONTHLY,
        proration: ProrationMethod.NONE,
        cfEnabled: false,
        cfMax: 0,
        encEnabled: false,
        encMax: 0,
      },
    ];

    for (const cfg of stdConfigs) {
      const ltId = leaveTypeMap.get(cfg.code);
      if (!ltId) continue;
      const plt = await prisma.leavePolicyLeaveType.create({
        data: {
          policyVersionId: v1.id,
          leaveTypeId: ltId,
          annualEntitlement: cfg.annualEntitlement,
          minDuration: cfg.minDuration,
          advanceNoticeDays: cfg.advanceNoticeDays,
          probationEligible: cfg.probationEligible,
          maxNegativeBalance: cfg.code === 'UNPAID' ? 30 : 0,
          backdateLimitDays: 30,
          sandwichRuleJson: { mode: 'DISABLED' },
        },
      });
      await prisma.leaveAccrualRule.create({
        data: {
          policyLeaveTypeId: plt.id,
          frequency: cfg.frequency,
          accrualDay: 1,
          prorationMethod: cfg.proration,
          joiningCutoffDay: 15,
          roundingMode: RoundingMode.NEAREST_HALF,
        },
      });
      await prisma.leaveCarryForwardRule.create({
        data: {
          policyLeaveTypeId: plt.id,
          enabled: cfg.cfEnabled,
          maxCarryForwardDays: cfg.cfMax,
          expiryMonths: cfg.cfEnabled ? 3 : null,
          consumptionPriority: ConsumptionPriority.CARRY_FORWARD_FIRST,
        },
      });
      await prisma.leaveEncashmentRule.create({
        data: {
          policyLeaveTypeId: plt.id,
          enabled: cfg.encEnabled,
          minBalanceToRetain: 5,
          maxEncashmentDays: cfg.encMax,
          requiresHrApproval: true,
        },
      });
    }
  }

  // Assign default calendars & policy to seeded employees missing them
  for (const [, profileId] of profileByCode) {
    await prisma.employeeProfile.updateMany({
      where: { id: profileId, workScheduleId: null },
      data: { workScheduleId: monFriCal.id },
    });
    await prisma.employeeProfile.updateMany({
      where: { id: profileId, holidayCalendarId: null },
      data: { holidayCalendarId: usHolidayCal.id },
    });
    const existingAssign = await prisma.employeeLeavePolicy.findFirst({
      where: { organizationId: org.id, employeeId: profileId, effectiveTo: null },
    });
    if (!existingAssign) {
      await prisma.employeeLeavePolicy.create({
        data: {
          organizationId: org.id,
          employeeId: profileId,
          policyId: stdPolicy.id,
          effectiveFrom: new Date('2026-01-01'),
        },
      });
      await prisma.employeeProfile.update({
        where: { id: profileId },
        data: { leavePolicyId: stdPolicy.id },
      });
    }
  }

  // 8. Phase 3 Seed: Opening leave balances in append-only ledger for 2026
  const seededProfiles = await prisma.employeeProfile.findMany({
    where: { organizationId: org.id, deletedAt: null },
    select: { id: true, employeeId: true, employmentStatus: true },
  });

  const openingGrants: Array<{ code: string; days: number; allowProbation: boolean }> = [
    { code: 'ANNUAL', days: 20, allowProbation: false },
    { code: 'CASUAL', days: 8, allowProbation: true },
    { code: 'SICK', days: 10, allowProbation: true },
    { code: 'WFH', days: 24, allowProbation: true },
    { code: 'UNPAID', days: 0, allowProbation: true },
  ];

  await prisma.$transaction(async (tx) => {
    for (const emp of seededProfiles) {
      for (const grant of openingGrants) {
        if (emp.employmentStatus === EmploymentStatus.PROBATION && !grant.allowProbation) continue;
        const ltId = leaveTypeMap.get(grant.code);
        if (!ltId) continue;

        await postLedgerTransaction(tx, {
          organizationId: org.id,
          employeeId: emp.id,
          leaveTypeId: ltId,
          leaveYear: 2026,
          txType: LedgerTxType.OPENING,
          amount: grant.days,
          periodKey: 'OPENING-2026',
          idempotencyKey: `seed:opening:${org.id}:${emp.id}:${ltId}:2026`,
          reason: 'Initial 2026 annual leave balance opening entry',
          actorId: null,
        });
      }
    }
  });

  // 9. Phase 4 Seed: Department Heads & Default Approval Workflows
  const engDeptId = deptMap.get('ENG');
  const hrDeptId = deptMap.get('HR');
  const priyaId = profileByCode.get('EMP-0002');
  if (engDeptId && marcusId) {
    await prisma.department.update({ where: { id: engDeptId }, data: { headEmployeeId: marcusId } });
  }
  if (hrDeptId && priyaId) {
    await prisma.department.update({ where: { id: hrDeptId }, data: { headEmployeeId: priyaId } });
  }

  const existingDefaultWf = await prisma.approvalWorkflow.findUnique({
    where: { organizationId_code: { organizationId: org.id, code: 'STD-MGR-48H' } },
  });
  if (!existingDefaultWf) {
    await prisma.approvalWorkflow.create({
      data: {
        organizationId: org.id,
        code: 'STD-MGR-48H',
        name: 'Standard Manager Approval (48h SLA)',
        description: 'Single-step reporting manager approval with 48-hour SLA escalation to HR Admin',
        isDefault: true,
        isActive: true,
        routingRulesJson: { priority: 1 },
        steps: {
          create: [
            {
              stepOrder: 1,
              mode: ApprovalMode.SEQUENTIAL,
              approverType: ApproverType.REPORTING_MANAGER,
              slaHours: 48,
              escalationTargetType: ApproverType.HR_ADMIN,
              allowAutoApproveOnTimeout: false,
            },
          ],
        },
      },
    });
  }

  const existingExtendedWf = await prisma.approvalWorkflow.findUnique({
    where: { organizationId_code: { organizationId: org.id, code: 'EXT-TWO-LEVEL' } },
  });
  if (!existingExtendedWf) {
    await prisma.approvalWorkflow.create({
      data: {
        organizationId: org.id,
        code: 'EXT-TWO-LEVEL',
        name: 'Extended Leave Two-Level Approval (5+ Days)',
        description: 'Sequential Reporting Manager followed by HR Admin review for requests of 5 or more days',
        isDefault: false,
        isActive: true,
        routingRulesJson: { minDays: 5, priority: 20 },
        steps: {
          create: [
            {
              stepOrder: 1,
              mode: ApprovalMode.SEQUENTIAL,
              approverType: ApproverType.REPORTING_MANAGER,
              slaHours: 48,
              escalationTargetType: ApproverType.DEPARTMENT_HEAD,
              allowAutoApproveOnTimeout: false,
            },
            {
              stepOrder: 2,
              mode: ApprovalMode.SEQUENTIAL,
              approverType: ApproverType.HR_ADMIN,
              slaHours: 48,
              escalationTargetType: ApproverType.HR_ADMIN,
              allowAutoApproveOnTimeout: false,
            },
          ],
        },
      },
    });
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
