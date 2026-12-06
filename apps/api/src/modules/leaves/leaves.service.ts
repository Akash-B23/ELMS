import { randomBytes } from 'node:crypto';
import { DataScope, LeaveApplicationStatus, Prisma } from '@prisma/client';
import {
  ERROR_CODES,
  PERMISSIONS,
  TERMINAL_OR_INACTIVE_LEAVE_STATUSES,
  type LeaveYearType,
  type PendingStrategy,
  type SandwichMode,
} from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { buildEmployeeScopeFilter, canReadSensitiveForEmployee } from '../../utils/scope.js';
import {
  readPrivateAttachment,
  savePrivateAttachment,
  validateAttachmentUpload,
} from '../../utils/storage.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { resolveEffectivePolicyVersion } from '../policies/policies.resolver.js';
import {
  calculateLeaveBreakdown,
  computeLeaveYearBounds,
  dateToIsoUtc,
  parseIsoDateParts,
} from '../../engines/leave-calculation/index.js';
import {
  ensureAndLockBalanceAccount,
  reserveBalanceOnSubmit,
} from '../../engines/balance-ledger/index.js';
import { initializeWorkflowOnSubmit } from '../../engines/approval-workflow/index.js';
import type {
  calculatePreviewSchema,
  createLeaveCommentSchema,
  createLeaveSchema,
  listLeavesQuerySchema,
  updateDraftLeaveSchema,
} from './leaves.schema.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

const leaveDetailInclude = {
  leaveType: {
    select: {
      id: true,
      code: true,
      name: true,
      displayColor: true,
      category: true,
      isPaid: true,
      attachmentRequired: true,
      attachmentThresholdDays: true,
    },
  },
  employee: {
    select: {
      id: true,
      employeeId: true,
      legalName: true,
      preferredName: true,
      officialEmail: true,
      departmentId: true,
      locationId: true,
      timezone: true,
    },
  },
  handoverPerson: {
    select: { id: true, employeeId: true, legalName: true, officialEmail: true },
  },
  days: { orderBy: { date: 'asc' as const } },
  attachments: {
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      createdAt: true,
      uploadedById: true,
    },
    orderBy: { createdAt: 'asc' as const },
  },
  history: {
    include: { actor: { select: { id: true, officialEmail: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
  comments: {
    include: {
      author: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
    },
    orderBy: { createdAt: 'asc' as const },
  },
  assignments: {
    include: {
      assignedApprover: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
      delegatedFrom: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
      actions: {
        include: {
          actor: {
            select: {
              id: true,
              officialEmail: true,
              employeeProfile: { select: { legalName: true, employeeId: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' as const },
      },
    },
    orderBy: [{ stepOrder: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.LeaveApplicationInclude;

function serializeLeave(app: any, maskSensitiveReason: boolean) {
  return {
    ...app,
    startDate: dateToIsoUtc(app.startDate),
    endDate: dateToIsoUtc(app.endDate),
    workingDays: Number(app.workingDays),
    requestedUnits: Number(app.requestedUnits),
    deductibleUnits: Number(app.deductibleUnits),
    reason: maskSensitiveReason ? '[Restricted]' : app.reason,
    days: app.days?.map((d: any) => ({
      ...d,
      date: dateToIsoUtc(d.date),
      unitValue: Number(d.unitValue),
      hours: d.hours !== null ? Number(d.hours) : null,
    })),
    attachments: maskSensitiveReason ? [] : app.attachments,
  };
}

async function resolveCalculationContext(
  db: DbClient,
  organizationId: string,
  employeeProfileId: string,
  leaveTypeId: string,
  startDateIso: string,
  endDateIso: string,
  excludeLeaveId?: string,
) {
  const employee = await db.employeeProfile.findFirst({
    where: { id: employeeProfileId, organizationId, deletedAt: null },
  });
  if (!employee) throw new NotFoundError('Employee profile not found');

  const leaveType = await db.leaveType.findFirst({
    where: { id: leaveTypeId, organizationId, deletedAt: null },
  });
  if (!leaveType) throw new NotFoundError('Leave type not found');

  // Working calendar (assigned or org default)
  let workingCalendar = employee.workScheduleId
    ? await db.workingCalendar.findFirst({
        where: { id: employee.workScheduleId, organizationId, deletedAt: null, isActive: true },
        include: { days: true },
      })
    : null;
  if (!workingCalendar) {
    workingCalendar = await db.workingCalendar.findFirst({
      where: { organizationId, deletedAt: null, isActive: true },
      orderBy: { isDefault: 'desc' },
      include: { days: true },
    });
  }
  if (!workingCalendar) {
    throw new BusinessRuleError('No active working calendar is configured for your organization');
  }

  // Holiday calendar(s) covering requested years
  const startYear = parseIsoDateParts(startDateIso).year;
  const endYear = parseIsoDateParts(endDateIso).year;
  const years = startYear === endYear ? [startYear] : [startYear, endYear];

  const holidayCalendars = await db.holidayCalendar.findMany({
    where: {
      organizationId,
      deletedAt: null,
      isActive: true,
      year: { in: years },
      OR: [
        ...(employee.holidayCalendarId ? [{ id: employee.holidayCalendarId }] : []),
        { locationId: employee.locationId },
        { isDefault: true },
      ],
    },
    include: { holidays: true },
  });

  // Pick best calendar per year: employee assigned > location > org default
  const holidays: Array<{
    id: string;
    name: string;
    date: string;
    holidayType: any;
    isHalfDay: boolean;
  }> = [];
  for (const yr of years) {
    const forYear = holidayCalendars.filter((c) => c.year === yr);
    const chosen =
      forYear.find((c) => c.id === employee.holidayCalendarId) ??
      forYear.find((c) => c.locationId === employee.locationId) ??
      forYear.find((c) => c.isDefault) ??
      forYear[0];
    if (chosen) {
      for (const h of chosen.holidays) {
        holidays.push({
          id: h.id,
          name: h.name,
          date: dateToIsoUtc(h.date),
          holidayType: h.holidayType,
          isHalfDay: h.isHalfDay,
        });
      }
    }
  }

  // Active leave policy on startDate
  const startDateObj = new Date(`${startDateIso}T00:00:00.000Z`);
  const endDateObj = new Date(`${endDateIso}T00:00:00.000Z`);

  const assignment = await db.employeeLeavePolicy.findFirst({
    where: {
      organizationId,
      employeeId: employee.id,
      effectiveFrom: { lte: startDateObj },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: startDateObj } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });
  const policyId = assignment?.policyId ?? employee.leavePolicyId;
  if (!policyId) {
    throw new BusinessRuleError('No leave policy is assigned to your profile. Contact HR.');
  }

  const policy = await db.leavePolicy.findFirst({
    where: { id: policyId, organizationId, deletedAt: null, isActive: true },
    include: {
      versions: {
        include: {
          leaveTypes: true,
        },
      },
    },
  });
  if (!policy) {
    throw new BusinessRuleError('Assigned leave policy is inactive or unavailable.');
  }

  const activeVersion = resolveEffectivePolicyVersion(policy.versions, startDateObj, false);
  if (!activeVersion) {
    throw new BusinessRuleError(`No active policy version covers ${startDateIso}.`);
  }

  const policyLeaveType = activeVersion.leaveTypes.find((lt) => lt.leaveTypeId === leaveType.id);
  if (!policyLeaveType) {
    throw new BusinessRuleError(`${leaveType.name} is not enabled under your active leave policy.`);
  }

  const existingLeaves = await db.leaveApplication.findMany({
    where: {
      organizationId,
      employeeId: employee.id,
      ...(excludeLeaveId ? { id: { not: excludeLeaveId } } : {}),
      status: { notIn: [...TERMINAL_OR_INACTIVE_LEAVE_STATUSES] as LeaveApplicationStatus[] },
      startDate: { lte: endDateObj },
      endDate: { gte: startDateObj },
    },
    select: {
      id: true,
      referenceNumber: true,
      startDate: true,
      endDate: true,
      startHalf: true,
      endHalf: true,
      startTime: true,
      endTime: true,
      status: true,
    },
  });

  const bounds = computeLeaveYearBounds(
    startDateIso,
    activeVersion.leaveYearType as LeaveYearType,
    activeVersion.leaveYearStartMonth,
  );

  return {
    employee,
    leaveType,
    workingCalendar,
    holidays,
    policy,
    activeVersion,
    policyLeaveType,
    leaveYear: bounds.leaveYear,
    existingLeaves: existingLeaves.map((l) => ({
      ...l,
      startDate: dateToIsoUtc(l.startDate),
      endDate: dateToIsoUtc(l.endDate),
    })),
  };
}

function runCalculationFromContext(
  ctx: Awaited<ReturnType<typeof resolveCalculationContext>>,
  input: {
    startDate: string;
    endDate: string;
    startHalf: any;
    endHalf: any;
    startTime?: string | null;
    endTime?: string | null;
    currentAvailableBalance: number;
    hasAttachment?: boolean;
  },
) {
  const sandwichRaw = (ctx.policyLeaveType.sandwichRuleJson as { mode?: SandwichMode } | null)?.mode ?? 'DISABLED';
  return calculateLeaveBreakdown({
    startDate: input.startDate,
    endDate: input.endDate,
    startHalf: input.startHalf,
    endHalf: input.endHalf,
    startTime: input.startTime,
    endTime: input.endTime,
    hasAttachment: input.hasAttachment,
    currentAvailableBalance: input.currentAvailableBalance,
    employee: {
      id: ctx.employee.id,
      employmentStatus: ctx.employee.employmentStatus,
      employmentTypeId: ctx.employee.employmentTypeId,
      joiningDate: dateToIsoUtc(ctx.employee.joiningDate),
      probationEndDate: ctx.employee.probationEndDate ? dateToIsoUtc(ctx.employee.probationEndDate) : null,
      lastWorkingDate: ctx.employee.lastWorkingDate ? dateToIsoUtc(ctx.employee.lastWorkingDate) : null,
      timezone: ctx.employee.timezone || 'UTC',
    },
    workingSchedule: {
      id: ctx.workingCalendar.id,
      name: ctx.workingCalendar.name,
      scheduleType: ctx.workingCalendar.scheduleType,
      hoursPerDay: Number(ctx.workingCalendar.hoursPerDay),
      cycleLengthDays: ctx.workingCalendar.cycleLengthDays,
      days: ctx.workingCalendar.days,
    },
    holidays: ctx.holidays,
    leaveType: {
      id: ctx.leaveType.id,
      code: ctx.leaveType.code,
      name: ctx.leaveType.name,
      displayColor: ctx.leaveType.displayColor,
      category: ctx.leaveType.category,
      isPaid: ctx.leaveType.isPaid,
      isActive: ctx.leaveType.isActive,
      allowHalfDay: ctx.leaveType.allowHalfDay,
      allowHourly: ctx.leaveType.allowHourly,
      allowNegativeBalance: ctx.leaveType.allowNegativeBalance,
      allowBackdated: ctx.leaveType.allowBackdated,
      attachmentRequired: ctx.leaveType.attachmentRequired,
      attachmentThresholdDays: ctx.leaveType.attachmentThresholdDays,
      effectiveFrom: dateToIsoUtc(ctx.leaveType.effectiveFrom),
      effectiveTo: ctx.leaveType.effectiveTo ? dateToIsoUtc(ctx.leaveType.effectiveTo) : null,
    },
    policyVersion: {
      id: ctx.activeVersion.id,
      versionNumber: ctx.activeVersion.versionNumber,
      leaveYearType: ctx.activeVersion.leaveYearType as LeaveYearType,
      leaveYearStartMonth: ctx.activeVersion.leaveYearStartMonth,
      pendingStrategy: ctx.activeVersion.pendingStrategy as PendingStrategy,
    },
    policyLeaveType: {
      id: ctx.policyLeaveType.id,
      annualEntitlement: Number(ctx.policyLeaveType.annualEntitlement),
      minDuration: Number(ctx.policyLeaveType.minDuration),
      maxDuration: ctx.policyLeaveType.maxDuration !== null ? Number(ctx.policyLeaveType.maxDuration) : null,
      maxConsecutiveDays: ctx.policyLeaveType.maxConsecutiveDays,
      advanceNoticeDays: ctx.policyLeaveType.advanceNoticeDays,
      bookingHorizonDays: ctx.policyLeaveType.bookingHorizonDays,
      probationEligible: ctx.policyLeaveType.probationEligible,
      maxNegativeBalance: Number(ctx.policyLeaveType.maxNegativeBalance),
      backdateLimitDays: ctx.policyLeaveType.backdateLimitDays,
      sandwichRule: { mode: sandwichRaw },
      approvalWorkflowId: ctx.policyLeaveType.approvalWorkflowId,
    },
    existingLeaves: ctx.existingLeaves,
  });
}

export async function calculatePreview(
  auth: AuthContext,
  input: z.infer<typeof calculatePreviewSchema>,
) {
  const targetEmployeeId = input.employeeId ?? auth.employeeProfileId;
  if (!targetEmployeeId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }
  if (
    targetEmployeeId !== auth.employeeProfileId &&
    auth.permissions[PERMISSIONS.LEAVE_READ] !== DataScope.ORGANIZATION
  ) {
    throw new ForbiddenError('Cannot calculate leave preview for another employee');
  }

  const ctx = await resolveCalculationContext(
    prisma,
    auth.organizationId,
    targetEmployeeId,
    input.leaveTypeId,
    input.startDate,
    input.endDate,
  );

  const account = await prisma.leaveBalanceAccount.findUnique({
    where: {
      organizationId_employeeId_leaveTypeId_leaveYear: {
        organizationId: auth.organizationId,
        employeeId: ctx.employee.id,
        leaveTypeId: ctx.leaveType.id,
        leaveYear: ctx.leaveYear,
      },
    },
  });

  const result = runCalculationFromContext(ctx, {
    ...input,
    currentAvailableBalance: Number(account?.availableBalance ?? 0),
  });

  return {
    ...result,
    policyName: ctx.policy.name,
    policyVersionNumber: ctx.activeVersion.versionNumber,
    pendingStrategy: ctx.activeVersion.pendingStrategy,
    leaveType: {
      id: ctx.leaveType.id,
      code: ctx.leaveType.code,
      name: ctx.leaveType.name,
      displayColor: ctx.leaveType.displayColor,
      category: ctx.leaveType.category,
      isPaid: ctx.leaveType.isPaid,
    },
  };
}

function generateReferenceNumber(leaveYear: number): string {
  const code = randomBytes(3).toString('hex').toUpperCase();
  return `LV-${leaveYear}-${code}`;
}

export async function createLeaveApplication(
  auth: AuthContext,
  input: z.infer<typeof createLeaveSchema>,
  idempotencyKey: string,
  meta: { requestId?: string },
) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }

  const employeeId = auth.employeeProfileId;

  return prisma.$transaction(async (tx) => {
    // Serialize concurrent submissions / idempotent retries for the same employee
    await tx.$executeRaw`
      SELECT id FROM employee_profiles
      WHERE id = ${employeeId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;

    const existingIdempotent = await tx.leaveApplication.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: auth.organizationId,
          idempotencyKey,
        },
      },
      include: leaveDetailInclude,
    });
    if (existingIdempotent) {
      return { application: serializeLeave(existingIdempotent, false), replayed: true };
    }

    if (input.handoverPersonId) {
      if (input.handoverPersonId === employeeId) {
        throw new BusinessRuleError('Handover person cannot be yourself');
      }
      const handoverEmp = await tx.employeeProfile.findFirst({
        where: { id: input.handoverPersonId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!handoverEmp) {
        throw new BusinessRuleError('Selected handover person was not found in your organization');
      }
    }

    const ctx = await resolveCalculationContext(
      tx,
      auth.organizationId,
      employeeId,
      input.leaveTypeId,
      input.startDate,
      input.endDate,
    );

    const lockedAccount = await ensureAndLockBalanceAccount(
      tx,
      auth.organizationId,
      employeeId,
      ctx.leaveType.id,
      ctx.leaveYear,
    );

    const calc = runCalculationFromContext(ctx, {
      startDate: input.startDate,
      endDate: input.endDate,
      startHalf: input.startHalf,
      endHalf: input.endHalf,
      startTime: input.startTime,
      endTime: input.endTime,
      currentAvailableBalance: lockedAccount.availableBalance,
      hasAttachment: false,
    });

    if (!calc.valid) {
      throw new BusinessRuleError(calc.errors[0]?.message ?? 'Leave validation failed', { errors: calc.errors });
    }

    if (input.submitImmediately && calc.attachmentRequiredForRequest) {
      throw new BusinessRuleError(
        `Supporting attachment is required for ${ctx.leaveType.name}. Save as draft, upload your document, and then submit.`,
        { code: 'ATTACHMENT_REQUIRED' },
      );
    }

    const referenceNumber = generateReferenceNumber(calc.leaveYear);
    const status = input.submitImmediately
      ? LeaveApplicationStatus.SUBMITTED
      : LeaveApplicationStatus.DRAFT;

    const policySnapshot = {
      policyId: ctx.policy.id,
      policyName: ctx.policy.name,
      policyVersionId: ctx.activeVersion.id,
      versionNumber: ctx.activeVersion.versionNumber,
      leaveYearType: ctx.activeVersion.leaveYearType,
      leaveYearStartMonth: ctx.activeVersion.leaveYearStartMonth,
      pendingStrategy: ctx.activeVersion.pendingStrategy,
      leaveTypeCode: ctx.leaveType.code,
      leaveTypeName: ctx.leaveType.name,
      isPaid: ctx.leaveType.isPaid,
      sandwichRule: ctx.policyLeaveType.sandwichRuleJson,
      maxNegativeBalance: Number(ctx.policyLeaveType.maxNegativeBalance),
    };

    const workflowSnapshot = {
      workflowId: ctx.policyLeaveType.approvalWorkflowId ?? null,
      routingMode: 'SINGLE_REPORTING_MANAGER',
      stepOrder: 1,
    };

    const created = await tx.leaveApplication.create({
      data: {
        organizationId: auth.organizationId,
        referenceNumber,
        employeeId,
        leaveTypeId: ctx.leaveType.id,
        policyVersionId: ctx.activeVersion.id,
        policySnapshotJson: policySnapshot as Prisma.InputJsonValue,
        workflowSnapshotJson: workflowSnapshot as Prisma.InputJsonValue,
        leaveYear: calc.leaveYear,
        startDate: new Date(`${input.startDate}T00:00:00.000Z`),
        endDate: new Date(`${input.endDate}T00:00:00.000Z`),
        startHalf: input.startHalf,
        endHalf: input.endHalf,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        timezone: calc.timezone,
        calendarDays: calc.calendarDays,
        workingDays: calc.workingDays,
        weekendDays: calc.weekendDays,
        holidayDays: calc.holidayDays,
        sandwichDays: calc.sandwichDays,
        requestedUnits: calc.requestedUnits,
        deductibleUnits: calc.deductibleUnits,
        reason: input.reason,
        handoverPersonId: input.handoverPersonId ?? null,
        handoverNotes: input.handoverNotes ?? null,
        contactDetails: input.contactDetails ?? null,
        status,
        currentStep: input.submitImmediately ? 1 : 0,
        idempotencyKey,
        submittedAt: input.submitImmediately ? new Date() : null,
        days: {
          create: calc.days.map((d) => ({
            date: new Date(`${d.date}T00:00:00.000Z`),
            dayType: d.dayType,
            unitValue: d.unitValue,
            isHalfDay: d.isHalfDay,
            hours: d.hours,
          })),
        },
        history: {
          create: {
            organizationId: auth.organizationId,
            fromStatus: null,
            toStatus: status,
            actorId: auth.userId,
            comment: input.submitImmediately ? 'Leave application submitted' : 'Saved as draft',
          },
        },
      },
    });

    if (input.submitImmediately) {
      await reserveBalanceOnSubmit(tx, {
        organizationId: auth.organizationId,
        employeeId,
        leaveTypeId: ctx.leaveType.id,
        leaveYear: calc.leaveYear,
        leaveApplicationId: created.id,
        amount: calc.deductibleUnits,
        pendingStrategy: ctx.activeVersion.pendingStrategy as PendingStrategy,
        maxNegativeBalance: ctx.leaveType.allowNegativeBalance
          ? Number(ctx.policyLeaveType.maxNegativeBalance)
          : 0,
        idempotencyKey,
        actorId: auth.userId,
        referenceNumber,
      });

      await initializeWorkflowOnSubmit(tx, {
        organizationId: auth.organizationId,
        leaveApplicationId: created.id,
        applicant: {
          id: ctx.employee.id,
          userId: ctx.employee.userId,
          departmentId: ctx.employee.departmentId,
          locationId: ctx.employee.locationId,
        },
        leaveTypeId: ctx.leaveType.id,
        requestedUnits: calc.requestedUnits,
        policyWorkflowId: ctx.policyLeaveType.approvalWorkflowId,
        actorId: auth.userId,
      });
    }

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: input.submitImmediately ? 'LEAVE_APPLICATION_SUBMITTED' : 'LEAVE_APPLICATION_DRAFT_CREATED',
      entityType: 'leave_application',
      entityId: created.id,
      newValues: {
        referenceNumber,
        leaveTypeCode: ctx.leaveType.code,
        startDate: input.startDate,
        endDate: input.endDate,
        deductibleUnits: calc.deductibleUnits,
        status,
      },
      requestId: meta.requestId,
    });

    const full = await tx.leaveApplication.findUnique({
      where: { id: created.id },
      include: leaveDetailInclude,
    });

    return { application: serializeLeave(full, false), replayed: false };
  });
}

export async function updateDraftLeave(
  auth: AuthContext,
  leaveId: string,
  input: z.infer<typeof updateDraftLeaveSchema>,
  meta: { requestId?: string },
) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.leaveApplication.findFirst({
      where: { id: leaveId, organizationId: auth.organizationId },
      include: { attachments: true },
    });
    if (!existing) throw new NotFoundError('Leave application not found');
    if (existing.employeeId !== auth.employeeProfileId) {
      throw new ForbiddenError('You can only edit your own draft leave applications');
    }
    if (existing.status !== LeaveApplicationStatus.DRAFT) {
      throw new ConflictError('Only DRAFT leave applications can be edited', ERROR_CODES.CONFLICT);
    }

    const startDate = input.startDate ?? dateToIsoUtc(existing.startDate);
    const endDate = input.endDate ?? dateToIsoUtc(existing.endDate);
    const leaveTypeId = input.leaveTypeId ?? existing.leaveTypeId;
    const startHalf = input.startHalf ?? existing.startHalf;
    const endHalf = input.endHalf ?? existing.endHalf;
    const startTime = input.startTime !== undefined ? input.startTime : existing.startTime;
    const endTime = input.endTime !== undefined ? input.endTime : existing.endTime;

    const ctx = await resolveCalculationContext(
      tx,
      auth.organizationId,
      existing.employeeId,
      leaveTypeId,
      startDate,
      endDate,
      existing.id,
    );

    const lockedAccount = await ensureAndLockBalanceAccount(
      tx,
      auth.organizationId,
      existing.employeeId,
      ctx.leaveType.id,
      ctx.leaveYear,
    );

    const calc = runCalculationFromContext(ctx, {
      startDate,
      endDate,
      startHalf,
      endHalf,
      startTime,
      endTime,
      currentAvailableBalance: lockedAccount.availableBalance,
      hasAttachment: existing.attachments.length > 0,
    });

    if (!calc.valid) {
      throw new BusinessRuleError(calc.errors[0]?.message ?? 'Leave validation failed', { errors: calc.errors });
    }

    await tx.leaveApplicationDay.deleteMany({ where: { leaveApplicationId: existing.id } });

    const updated = await tx.leaveApplication.update({
      where: { id: existing.id },
      data: {
        leaveTypeId: ctx.leaveType.id,
        policyVersionId: ctx.activeVersion.id,
        leaveYear: calc.leaveYear,
        startDate: new Date(`${startDate}T00:00:00.000Z`),
        endDate: new Date(`${endDate}T00:00:00.000Z`),
        startHalf,
        endHalf,
        startTime: startTime ?? null,
        endTime: endTime ?? null,
        timezone: calc.timezone,
        calendarDays: calc.calendarDays,
        workingDays: calc.workingDays,
        weekendDays: calc.weekendDays,
        holidayDays: calc.holidayDays,
        sandwichDays: calc.sandwichDays,
        requestedUnits: calc.requestedUnits,
        deductibleUnits: calc.deductibleUnits,
        reason: input.reason ?? existing.reason,
        handoverPersonId: input.handoverPersonId !== undefined ? input.handoverPersonId : existing.handoverPersonId,
        handoverNotes: input.handoverNotes !== undefined ? input.handoverNotes : existing.handoverNotes,
        contactDetails: input.contactDetails !== undefined ? input.contactDetails : existing.contactDetails,
        days: {
          create: calc.days.map((d) => ({
            date: new Date(`${d.date}T00:00:00.000Z`),
            dayType: d.dayType,
            unitValue: d.unitValue,
            isHalfDay: d.isHalfDay,
            hours: d.hours,
          })),
        },
      },
      include: leaveDetailInclude,
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_APPLICATION_DRAFT_UPDATED',
      entityType: 'leave_application',
      entityId: updated.id,
      newValues: { startDate, endDate, deductibleUnits: calc.deductibleUnits },
      requestId: meta.requestId,
    });

    return serializeLeave(updated, false);
  });
}

export async function submitDraftLeave(
  auth: AuthContext,
  leaveId: string,
  idempotencyKey: string,
  meta: { requestId?: string },
) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }
  const employeeId = auth.employeeProfileId;

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT id FROM employee_profiles
      WHERE id = ${employeeId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;

    const existing = await tx.leaveApplication.findFirst({
      where: { id: leaveId, organizationId: auth.organizationId },
      include: { attachments: true },
    });
    if (!existing) throw new NotFoundError('Leave application not found');
    if (existing.employeeId !== employeeId) {
      throw new ForbiddenError('You can only submit your own leave application');
    }

    if (
      existing.status !== LeaveApplicationStatus.DRAFT &&
      existing.idempotencyKey === idempotencyKey
    ) {
      const full = await tx.leaveApplication.findUnique({
        where: { id: existing.id },
        include: leaveDetailInclude,
      });
      return { application: serializeLeave(full, false), replayed: true };
    }

    if (existing.status !== LeaveApplicationStatus.DRAFT) {
      throw new ConflictError(`Cannot submit leave in status '${existing.status}'`, ERROR_CODES.CONFLICT);
    }

    const startDate = dateToIsoUtc(existing.startDate);
    const endDate = dateToIsoUtc(existing.endDate);

    const ctx = await resolveCalculationContext(
      tx,
      auth.organizationId,
      employeeId,
      existing.leaveTypeId,
      startDate,
      endDate,
      existing.id,
    );

    const lockedAccount = await ensureAndLockBalanceAccount(
      tx,
      auth.organizationId,
      employeeId,
      ctx.leaveType.id,
      ctx.leaveYear,
    );

    const calc = runCalculationFromContext(ctx, {
      startDate,
      endDate,
      startHalf: existing.startHalf,
      endHalf: existing.endHalf,
      startTime: existing.startTime,
      endTime: existing.endTime,
      currentAvailableBalance: lockedAccount.availableBalance,
      hasAttachment: existing.attachments.length > 0,
    });

    if (!calc.valid) {
      throw new BusinessRuleError(calc.errors[0]?.message ?? 'Leave validation failed', { errors: calc.errors });
    }

    if (calc.attachmentRequiredForRequest && existing.attachments.length === 0) {
      throw new BusinessRuleError(
        `Supporting attachment is required before submitting ${ctx.leaveType.name}.`,
        { code: 'ATTACHMENT_REQUIRED' },
      );
    }

    await tx.leaveApplicationDay.deleteMany({ where: { leaveApplicationId: existing.id } });

    const policySnapshot = {
      policyId: ctx.policy.id,
      policyName: ctx.policy.name,
      policyVersionId: ctx.activeVersion.id,
      versionNumber: ctx.activeVersion.versionNumber,
      leaveYearType: ctx.activeVersion.leaveYearType,
      leaveYearStartMonth: ctx.activeVersion.leaveYearStartMonth,
      pendingStrategy: ctx.activeVersion.pendingStrategy,
      leaveTypeCode: ctx.leaveType.code,
      leaveTypeName: ctx.leaveType.name,
      isPaid: ctx.leaveType.isPaid,
      sandwichRule: ctx.policyLeaveType.sandwichRuleJson,
      maxNegativeBalance: Number(ctx.policyLeaveType.maxNegativeBalance),
    };

    const updated = await tx.leaveApplication.update({
      where: { id: existing.id },
      data: {
        policyVersionId: ctx.activeVersion.id,
        policySnapshotJson: policySnapshot as Prisma.InputJsonValue,
        leaveYear: calc.leaveYear,
        timezone: calc.timezone,
        calendarDays: calc.calendarDays,
        workingDays: calc.workingDays,
        weekendDays: calc.weekendDays,
        holidayDays: calc.holidayDays,
        sandwichDays: calc.sandwichDays,
        requestedUnits: calc.requestedUnits,
        deductibleUnits: calc.deductibleUnits,
        status: LeaveApplicationStatus.SUBMITTED,
        currentStep: 1,
        idempotencyKey,
        submittedAt: new Date(),
        days: {
          create: calc.days.map((d) => ({
            date: new Date(`${d.date}T00:00:00.000Z`),
            dayType: d.dayType,
            unitValue: d.unitValue,
            isHalfDay: d.isHalfDay,
            hours: d.hours,
          })),
        },
        history: {
          create: {
            organizationId: auth.organizationId,
            fromStatus: LeaveApplicationStatus.DRAFT,
            toStatus: LeaveApplicationStatus.SUBMITTED,
            actorId: auth.userId,
            comment: 'Draft submitted for approval',
          },
        },
      },
    });

    await reserveBalanceOnSubmit(tx, {
      organizationId: auth.organizationId,
      employeeId,
      leaveTypeId: ctx.leaveType.id,
      leaveYear: calc.leaveYear,
      leaveApplicationId: updated.id,
      amount: calc.deductibleUnits,
      pendingStrategy: ctx.activeVersion.pendingStrategy as PendingStrategy,
      maxNegativeBalance: ctx.leaveType.allowNegativeBalance
        ? Number(ctx.policyLeaveType.maxNegativeBalance)
        : 0,
      idempotencyKey,
      actorId: auth.userId,
      referenceNumber: existing.referenceNumber,
    });

    await initializeWorkflowOnSubmit(tx, {
      organizationId: auth.organizationId,
      leaveApplicationId: updated.id,
      applicant: {
        id: ctx.employee.id,
        userId: ctx.employee.userId,
        departmentId: ctx.employee.departmentId,
        locationId: ctx.employee.locationId,
      },
      leaveTypeId: ctx.leaveType.id,
      requestedUnits: calc.requestedUnits,
      policyWorkflowId: ctx.policyLeaveType.approvalWorkflowId,
      actorId: auth.userId,
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_APPLICATION_SUBMITTED',
      entityType: 'leave_application',
      entityId: updated.id,
      oldValues: { status: LeaveApplicationStatus.DRAFT },
      newValues: {
        referenceNumber: existing.referenceNumber,
        status: LeaveApplicationStatus.SUBMITTED,
        deductibleUnits: calc.deductibleUnits,
      },
      requestId: meta.requestId,
    });

    const full = await tx.leaveApplication.findUnique({
      where: { id: updated.id },
      include: leaveDetailInclude,
    });

    return { application: serializeLeave(full, false), replayed: false };
  });
}

export async function listLeaves(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listLeavesQuerySchema>,
) {
  const scopeFilter = buildEmployeeScopeFilter(auth, scope);

  const where: Prisma.LeaveApplicationWhereInput = {
    organizationId: auth.organizationId,
    employee: scopeFilter,
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.fromDate ? { endDate: { gte: new Date(`${query.fromDate}T00:00:00.000Z`) } } : {}),
    ...(query.toDate ? { startDate: { lte: new Date(`${query.toDate}T00:00:00.000Z`) } } : {}),
    ...(query.search
      ? {
          OR: [
            { referenceNumber: { contains: query.search, mode: 'insensitive' } },
            { employee: { legalName: { contains: query.search, mode: 'insensitive' } } },
            { employee: { employeeId: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.LeaveApplicationOrderByWithRelationInput =
    query.sortBy === 'startDate'
      ? { startDate: query.sortOrder }
      : query.sortBy === 'status'
        ? { status: query.sortOrder }
        : { createdAt: query.sortOrder };

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    prisma.leaveApplication.findMany({
      where,
      skip,
      take: query.limit,
      orderBy,
      include: leaveDetailInclude,
    }),
    prisma.leaveApplication.count({ where }),
  ]);

  return {
    items: items.map((item) => {
      const canSeeSensitive = canReadSensitiveForEmployee(auth, item.employee);
      return serializeLeave(item, !canSeeSensitive);
    }),
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function getLeaveDetail(auth: AuthContext, scope: DataScope, leaveId: string) {
  const existsInOrg = await prisma.leaveApplication.findFirst({
    where: { id: leaveId, organizationId: auth.organizationId },
    select: { id: true },
  });
  if (!existsInOrg) throw new NotFoundError('Leave application not found');

  const item = await prisma.leaveApplication.findFirst({
    where: {
      id: leaveId,
      organizationId: auth.organizationId,
      OR: [
        { employee: buildEmployeeScopeFilter(auth, scope) },
        { assignments: { some: { assignedApproverId: auth.userId } } },
      ],
    },
    include: leaveDetailInclude,
  });
  if (!item) throw new ForbiddenError('Access denied outside your authorized scope');

  const canSeeSensitive = canReadSensitiveForEmployee(auth, item.employee);
  return serializeLeave(item, !canSeeSensitive);
}

export async function addLeaveComment(
  auth: AuthContext,
  scope: DataScope,
  leaveId: string,
  input: z.infer<typeof createLeaveCommentSchema>,
) {
  await getLeaveDetail(auth, scope, leaveId);
  return prisma.leaveApplicationComment.create({
    data: {
      organizationId: auth.organizationId,
      leaveApplicationId: leaveId,
      authorId: auth.userId,
      body: input.body,
    },
    include: {
      author: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
    },
  });
}

export async function getLeaveHistory(auth: AuthContext, scope: DataScope, leaveId: string) {
  const detail = await getLeaveDetail(auth, scope, leaveId);
  return detail.history;
}

export async function uploadLeaveAttachment(
  auth: AuthContext,
  leaveId: string,
  file: Express.Multer.File | undefined,
  meta: { requestId?: string },
) {
  if (!file) {
    throw new BusinessRuleError('Attachment file is required');
  }
  validateAttachmentUpload(file);

  const leave = await prisma.leaveApplication.findFirst({
    where: { id: leaveId, organizationId: auth.organizationId },
  });
  if (!leave) throw new NotFoundError('Leave application not found');
  if (leave.employeeId !== auth.employeeProfileId) {
    throw new ForbiddenError('You can only attach documents to your own leave application');
  }
  if (TERMINAL_OR_INACTIVE_LEAVE_STATUSES.includes(leave.status as any) && leave.status !== 'DRAFT') {
    throw new ConflictError(`Cannot attach files to leave in status '${leave.status}'`);
  }

  const saved = await savePrivateAttachment(
    auth.organizationId,
    leave.id,
    file.originalname,
    file.buffer,
  );

  return prisma.$transaction(async (tx) => {
    const attachment = await tx.leaveAttachment.create({
      data: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        fileName: saved.safeFileName,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storageKey: saved.storageKey,
        uploadedById: auth.userId,
      },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
        uploadedById: true,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_ATTACHMENT_UPLOADED',
      entityType: 'leave_attachment',
      entityId: attachment.id,
      newValues: { leaveApplicationId: leave.id, fileName: saved.safeFileName, sizeBytes: file.size },
      requestId: meta.requestId,
    });

    return attachment;
  });
}

export async function downloadLeaveAttachment(
  auth: AuthContext,
  scope: DataScope,
  leaveId: string,
  attachmentId: string,
) {
  const leave = await prisma.leaveApplication.findFirst({
    where: {
      id: leaveId,
      organizationId: auth.organizationId,
      employee: buildEmployeeScopeFilter(auth, scope),
    },
    select: {
      id: true,
      employeeId: true,
      employee: { select: { id: true, departmentId: true, locationId: true } },
    },
  });
  if (!leave) {
    throw new NotFoundError('Leave application or attachment not found');
  }

  if (!canReadSensitiveForEmployee(auth, leave.employee)) {
    throw new ForbiddenError('You do not have permission to download leave attachments');
  }

  const attachment = await prisma.leaveAttachment.findFirst({
    where: {
      id: attachmentId,
      leaveApplicationId: leave.id,
      organizationId: auth.organizationId,
    },
  });
  if (!attachment) throw new NotFoundError('Attachment not found');

  const buffer = await readPrivateAttachment(attachment.storageKey);
  return {
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    buffer,
  };
}
