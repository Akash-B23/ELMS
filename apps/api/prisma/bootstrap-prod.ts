import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import {
  AccountStatus,
  EmploymentStatus,
  PrismaClient,
  ScheduleType,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { SYSTEM_ROLES } from '@elms/shared';
import { DEFAULT_LEAVE_TYPES } from '../src/modules/leave-types/leave-types.defaults.js';
import { seedRbacCatalogAndOrgRoles } from './rbac-catalog.js';

export const prodBootstrapSchema = z.object({
  organizationName: z.string().trim().min(2).max(150),
  organizationSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Organization slug must be lowercase alphanumeric with hyphens'),
  organizationCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]+$/, 'Organization code must be uppercase alphanumeric'),
  defaultTimezone: z
    .string()
    .trim()
    .default('UTC')
    .refine((tz) => {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Invalid IANA timezone'),
  adminEmail: z.string().trim().email().transform((v) => v.toLowerCase()),
  adminEmployeeId: z.string().trim().min(2).max(40).default('ADMIN-0001'),
  adminName: z.string().trim().min(2).max(150),
  adminPassword: z
    .string()
    .min(12, 'Admin password must be at least 12 characters')
    .regex(/[A-Z]/, 'Admin password must contain an uppercase letter')
    .regex(/[a-z]/, 'Admin password must contain a lowercase letter')
    .regex(/[0-9]/, 'Admin password must contain a digit')
    .regex(/[^A-Za-z0-9]/, 'Admin password must contain a special character')
    .refine((pw) => pw !== 'ElmsDev@2026!', 'Must not use the development demo password'),
});

export type ProdBootstrapInput = z.input<typeof prodBootstrapSchema>;

export async function runProductionBootstrap(
  prisma: PrismaClient,
  rawInput: ProdBootstrapInput,
) {
  const input = prodBootstrapSchema.parse(rawInput);

  if (
    process.env.NODE_ENV === 'production' &&
    input.adminEmail.endsWith('@acme.local')
  ) {
    throw new Error('Refusing to bootstrap demo @acme.local email in production');
  }

  const passwordHash = await argon2.hash(input.adminPassword, { type: argon2.argon2id });

  return prisma.$transaction(async (tx) => {
    const existingOrg = await tx.organization.findUnique({
      where: { slug: input.organizationSlug },
    });
    if (existingOrg) {
      throw new Error(
        `Organization with slug '${input.organizationSlug}' already exists; bootstrap is one-time per organization.`,
      );
    }

    const org = await tx.organization.create({
      data: {
        name: input.organizationName,
        slug: input.organizationSlug,
        code: input.organizationCode,
        defaultTimezone: input.defaultTimezone,
        multiOrgEnabled: true,
        settings: {
          create: {
            selfRegistrationEnabled: false,
            allowEmployeeIdLogin: true,
          },
        },
      },
    });

    const roleMap = await seedRbacCatalogAndOrgRoles(tx, org.id);

    const dept = await tx.department.create({
      data: { organizationId: org.id, code: 'EXEC', name: 'Executive & Administration' },
    });
    const desig = await tx.designation.create({
      data: { organizationId: org.id, code: 'ADMIN', name: 'System Administrator', level: 5 },
    });
    const hq = await tx.location.create({
      data: {
        organizationId: org.id,
        code: 'HQ',
        name: 'Primary Headquarters',
        country: 'Global',
        timezone: input.defaultTimezone,
      },
    });
    const empType = await tx.employmentType.create({
      data: { organizationId: org.id, code: 'PERMANENT', name: 'Permanent' },
    });

    const workCal = await tx.workingCalendar.create({
      data: {
        organizationId: org.id,
        code: 'STD-MON-FRI',
        name: 'Standard Monday–Friday',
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

    const todayStart = new Date(`${new Date().toISOString().slice(0, 4)}-01-01T00:00:00.000Z`);
    for (const tpl of DEFAULT_LEAVE_TYPES) {
      await tx.leaveType.create({
        data: {
          organizationId: org.id,
          ...tpl,
          effectiveFrom: todayStart,
        },
      });
    }

    const adminUser = await tx.user.create({
      data: {
        organizationId: org.id,
        officialEmail: input.adminEmail,
        employeeCodeLogin: input.adminEmployeeId,
        passwordHash,
        passwordHistoryJson: [passwordHash],
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });

    const adminProfile = await tx.employeeProfile.create({
      data: {
        organizationId: org.id,
        userId: adminUser.id,
        employeeId: input.adminEmployeeId,
        legalName: input.adminName,
        preferredName: input.adminName.split(' ')[0],
        officialEmail: input.adminEmail,
        joiningDate: new Date(),
        employmentStatus: EmploymentStatus.ACTIVE,
        employmentTypeId: empType.id,
        departmentId: dept.id,
        designationId: desig.id,
        locationId: hq.id,
        country: 'Global',
        timezone: input.defaultTimezone,
        workScheduleId: workCal.id,
      },
    });

    const superAdminRoleId = roleMap.get(SYSTEM_ROLES.SUPER_ADMIN);
    if (!superAdminRoleId) {
      throw new Error('SUPER_ADMIN role was not created during bootstrap');
    }

    await tx.userRole.create({
      data: {
        organizationId: org.id,
        userId: adminUser.id,
        roleId: superAdminRoleId,
      },
    });

    await tx.auditLog.create({
      data: {
        organizationId: org.id,
        actorId: adminUser.id,
        action: 'PROD_BOOTSTRAP_CREATED',
        entityType: 'organization',
        entityId: org.id,
        newValuesJson: {
          organizationSlug: org.slug,
          adminEmail: adminUser.officialEmail,
          adminEmployeeId: adminProfile.employeeId,
        },
        reason: 'Initial production organization & Super Admin bootstrap',
      },
    });

    return {
      organizationId: org.id,
      organizationSlug: org.slug,
      adminUserId: adminUser.id,
      adminEmployeeProfileId: adminProfile.id,
      adminEmail: adminUser.officialEmail,
    };
  }, { maxWait: 10000, timeout: 60000 });
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const result = await runProductionBootstrap(prisma, {
      organizationName: process.env.BOOTSTRAP_ORG_NAME ?? '',
      organizationSlug: process.env.BOOTSTRAP_ORG_SLUG ?? '',
      organizationCode: process.env.BOOTSTRAP_ORG_CODE ?? '',
      defaultTimezone: process.env.BOOTSTRAP_ORG_TIMEZONE ?? 'UTC',
      adminEmail: process.env.BOOTSTRAP_ADMIN_EMAIL ?? '',
      adminEmployeeId: process.env.BOOTSTRAP_ADMIN_EMPLOYEE_ID ?? 'ADMIN-0001',
      adminName: process.env.BOOTSTRAP_ADMIN_NAME ?? '',
      adminPassword: process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '',
    });
    console.log('Production bootstrap completed:', result);
  } finally {
    await prisma.$disconnect();
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error('Production bootstrap failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
