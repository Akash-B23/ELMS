import { randomBytes } from 'node:crypto';
import {
  ApprovalAssignmentStatus,
  ApproverType,
  DataScope,
  LeaveApplicationStatus,
  LeaveChangeRequestStatus,
  LedgerTxType,
  Prisma,
} from '@prisma/client';
import {
  ERROR_CODES,
  NOTIFICATION_EVENTS,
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
  generatePrivateSignedUrl,
  readPrivateAttachment,
  savePrivateAttachment,
  validateAttachmentUpload,
} from '../../utils/storage.js';
import { env } from '../../config/env.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { resolveEffectivePolicyVersion } from '../policies/policies.resolver.js';
import {
  calculateLeaveBreakdown,
  computeLeaveYearBounds,
  dateToIsoUtc,
  getTodayIsoInTimezone,
  parseIsoDateParts,
} from '../../engines/leave-calculation/index.js';
import {
  ensureAndLockBalanceAccount,
  postLedgerTransaction,
  releaseReservedBalance,
  reserveBalanceOnSubmit,
  reverseLeaveConsumption,
} from '../../engines/balance-ledger/index.js';
import {
  createAssignmentsForStepOrder,
  initializeWorkflowOnSubmit,
  resolveApproverUserIds,
  resolveDelegatedApprover,
  transitionLeaveStatus,
  type WorkflowSnapshot,
} from '../../engines/approval-workflow/index.js';
import {
  dispatchManyNotifications,
  dispatchNotification,
} from '../../engines/notification-engine/index.js';
import type {
  calculatePreviewSchema,
  cancelLeaveSchema,
  createLeaveCommentSchema,
  createLeaveSchema,
  listLeavesQuerySchema,
  modifyLeaveSchema,
  updateDraftLeaveSchema,
  withdrawLeaveSchema,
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
      userId: true,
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
  cancellationRequests: {
    include: {
      reviewedBy: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' as const },
  },
  modificationRequests: {
    include: {
      reviewedBy: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' as const },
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
    input.excludeLeaveId,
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

  const txResult = await prisma.$transaction(async (tx) => {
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

  if (!txResult.replayed && input.submitImmediately) {
    await notifyAfterLeaveSubmitted(auth.organizationId, txResult.application);
  }

  return txResult;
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

  const txResult = await prisma.$transaction(async (tx) => {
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

  if (!txResult.replayed) {
    await notifyAfterLeaveSubmitted(auth.organizationId, txResult.application);
  }

  return txResult;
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
    file.mimetype,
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
  delivery: 'stream' | 'signed-url' = 'stream',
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

  if (delivery === 'signed-url' && env.STORAGE_DRIVER === 's3') {
    const signed = await generatePrivateSignedUrl(
      attachment.storageKey,
      attachment.fileName,
      attachment.mimeType,
    );
    return {
      mode: 'signed-url' as const,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      signedUrl: signed.signedUrl,
      expiresInSeconds: signed.expiresInSeconds,
    };
  }

  const buffer = await readPrivateAttachment(attachment.storageKey);
  return {
    mode: 'stream' as const,
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    buffer,
  };
}

async function notifyAfterLeaveSubmitted(organizationId: string, application: any) {
  const notifications: Parameters<typeof dispatchManyNotifications>[0] = [];

  if (application?.employee?.userId && application?.employee?.officialEmail) {
    notifications.push({
      organizationId,
      eventKey: NOTIFICATION_EVENTS.LEAVE_SUBMITTED,
      dedupeKey: `leave-submitted:${application.id}:${application.employee.userId}`,
      recipient: {
        userId: application.employee.userId,
        email: application.employee.officialEmail,
        name: application.employee.legalName,
      },
      variables: {
        referenceNumber: application.referenceNumber,
        leaveTypeName: application.leaveType?.name ?? 'Leave',
        startDate: application.startDate,
        endDate: application.endDate,
        deductibleUnits: application.deductibleUnits,
      },
      entityType: 'leave_application',
      entityId: application.id,
    });
  }

  const pendingAssignments = (application?.assignments ?? []).filter(
    (a: any) => a.status === ApprovalAssignmentStatus.PENDING && a.assignedApprover?.id,
  );
  for (const assignment of pendingAssignments) {
    notifications.push({
      organizationId,
      eventKey: NOTIFICATION_EVENTS.APPROVAL_REQUIRED,
      dedupeKey: `approval-required:${assignment.id}:${assignment.assignedApprover.id}`,
      recipient: {
        userId: assignment.assignedApprover.id,
        email: assignment.assignedApprover.officialEmail,
        name:
          assignment.assignedApprover.employeeProfile?.legalName ??
          assignment.assignedApprover.officialEmail,
      },
      variables: {
        referenceNumber: application.referenceNumber,
        applicantName: application.employee?.legalName ?? 'Employee',
        leaveTypeName: application.leaveType?.name ?? 'Leave',
        startDate: application.startDate,
        endDate: application.endDate,
        deductibleUnits: application.deductibleUnits,
      },
      entityType: 'leave_application',
      entityId: application.id,
    });
  }

  await dispatchManyNotifications(notifications);
}

const WITHDRAWABLE_STATUSES: LeaveApplicationStatus[] = [
  LeaveApplicationStatus.SUBMITTED,
  LeaveApplicationStatus.PENDING_APPROVAL,
  LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
  LeaveApplicationStatus.PENDING_HR_REVIEW,
  LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
  LeaveApplicationStatus.PARTIALLY_APPROVED,
];

export async function withdrawLeave(
  auth: AuthContext,
  leaveId: string,
  input: z.infer<typeof withdrawLeaveSchema>,
  idempotencyKey: string,
  meta: { requestId?: string },
) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }
  const employeeId = auth.employeeProfileId;

  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT id FROM leave_applications
      WHERE id = ${leaveId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;

    const leave = await tx.leaveApplication.findFirst({
      where: { id: leaveId, organizationId: auth.organizationId },
      include: {
        employee: { select: { id: true, userId: true, legalName: true, officialEmail: true } },
        leaveType: { select: { name: true } },
        assignments: {
          where: { status: ApprovalAssignmentStatus.PENDING },
          include: {
            assignedApprover: {
              select: {
                id: true,
                officialEmail: true,
                employeeProfile: { select: { legalName: true } },
              },
            },
          },
        },
      },
    });
    if (!leave) throw new NotFoundError('Leave application not found');
    if (leave.employeeId !== employeeId) {
      throw new ForbiddenError('You can only withdraw your own leave application');
    }

    if (leave.status === LeaveApplicationStatus.WITHDRAWN) {
      const full = await tx.leaveApplication.findUnique({
        where: { id: leave.id },
        include: leaveDetailInclude,
      });
      return { application: serializeLeave(full, false), replayed: true, pendingApprovers: [] };
    }

    if (!WITHDRAWABLE_STATUSES.includes(leave.status)) {
      throw new ConflictError(
        `Cannot withdraw leave application in status '${leave.status}'`,
        ERROR_CODES.CONFLICT,
      );
    }

    const pendingApprovers = leave.assignments.map((a) => ({
      userId: a.assignedApprover.id,
      email: a.assignedApprover.officialEmail,
      name: a.assignedApprover.employeeProfile?.legalName ?? a.assignedApprover.officialEmail,
    }));

    const reasonText = input.reason?.trim() || 'Withdrawn by employee';
    await transitionLeaveStatus(tx, {
      organizationId: auth.organizationId,
      leaveApplicationId: leave.id,
      fromStatus: leave.status,
      toStatus: LeaveApplicationStatus.WITHDRAWN,
      actorId: auth.userId,
      comment: reasonText,
    });

    await tx.approvalAssignment.updateMany({
      where: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        status: ApprovalAssignmentStatus.PENDING,
      },
      data: {
        status: ApprovalAssignmentStatus.CANCELLED,
        actedAt: new Date(),
      },
    });

    const policySnapshot = (leave.policySnapshotJson ?? {}) as { pendingStrategy?: PendingStrategy };
    if (policySnapshot.pendingStrategy === 'RESERVE_ON_SUBMIT') {
      await releaseReservedBalance(tx, {
        organizationId: auth.organizationId,
        employeeId: leave.employeeId,
        leaveTypeId: leave.leaveTypeId,
        leaveYear: leave.leaveYear,
        leaveApplicationId: leave.id,
        amount: Number(leave.deductibleUnits),
        idempotencyKey: `withdraw-release:${leave.id}:${idempotencyKey}`,
        actorId: auth.userId,
        reason: `Release reservation on withdrawal of ${leave.referenceNumber}`,
      });
    }

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_APPLICATION_WITHDRAWN',
      entityType: 'leave_application',
      entityId: leave.id,
      oldValues: { status: leave.status },
      newValues: { status: LeaveApplicationStatus.WITHDRAWN },
      reason: reasonText,
      requestId: meta.requestId,
    });

    const full = await tx.leaveApplication.findUnique({
      where: { id: leave.id },
      include: leaveDetailInclude,
    });

    return {
      application: serializeLeave(full, false),
      replayed: false,
      pendingApprovers,
    };
  });

  if (!txResult.replayed && txResult.pendingApprovers.length > 0) {
    await dispatchManyNotifications(
      txResult.pendingApprovers.map((approver) => ({
        organizationId: auth.organizationId,
        eventKey: NOTIFICATION_EVENTS.LEAVE_WITHDRAWN,
        dedupeKey: `leave-withdrawn:${txResult.application.id}:${approver.userId}`,
        recipient: approver,
        variables: {
          referenceNumber: txResult.application.referenceNumber,
          applicantName: txResult.application.employee.legalName,
          startDate: txResult.application.startDate,
          endDate: txResult.application.endDate,
        },
        entityType: 'leave_application',
        entityId: txResult.application.id,
      })),
    );
  }

  return txResult.application;
}

export async function cancelLeave(
  auth: AuthContext,
  leaveId: string,
  input: z.infer<typeof cancelLeaveSchema>,
  idempotencyKey: string,
  meta: { requestId?: string },
) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }
  const employeeId = auth.employeeProfileId;

  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT id FROM leave_applications
      WHERE id = ${leaveId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;

    const leave = await tx.leaveApplication.findFirst({
      where: { id: leaveId, organizationId: auth.organizationId },
      include: {
        employee: {
          select: {
            id: true,
            userId: true,
            legalName: true,
            officialEmail: true,
            departmentId: true,
            locationId: true,
            timezone: true,
          },
        },
        leaveType: { select: { id: true, name: true } },
      },
    });
    if (!leave) throw new NotFoundError('Leave application not found');
    if (leave.employeeId !== employeeId) {
      throw new ForbiddenError('You can only cancel your own leave application');
    }

    if (
      leave.status === LeaveApplicationStatus.CANCELLED ||
      leave.status === LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL
    ) {
      const full = await tx.leaveApplication.findUnique({
        where: { id: leave.id },
        include: leaveDetailInclude,
      });
      return {
        application: serializeLeave(full, false),
        replayed: true,
        directCancelled: leave.status === LeaveApplicationStatus.CANCELLED,
        notifyApproverIds: [] as string[],
      };
    }

    if (leave.status !== LeaveApplicationStatus.APPROVED) {
      throw new ConflictError(
        `Only APPROVED leave applications can be cancelled (current status: '${leave.status}')`,
        ERROR_CODES.CONFLICT,
      );
    }

    const existingPendingCancel = await tx.leaveCancellationRequest.findFirst({
      where: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        status: LeaveChangeRequestStatus.PENDING,
      },
    });
    if (existingPendingCancel) {
      throw new ConflictError('A cancellation request is already pending for this leave');
    }

    const todayIso = getTodayIsoInTimezone(leave.timezone || leave.employee.timezone || 'UTC');
    const startIso = dateToIsoUtc(leave.startDate);
    const isFutureLeave = startIso > todayIso;
    const directCancel = isFutureLeave && input.mode !== 'REQUEST_APPROVAL';

    if (directCancel) {
      await tx.leaveCancellationRequest.create({
        data: {
          organizationId: auth.organizationId,
          leaveApplicationId: leave.id,
          requestedById: auth.userId,
          reason: input.reason,
          status: LeaveChangeRequestStatus.APPROVED,
          reviewedById: auth.userId,
          reviewComment: 'Direct cancellation before leave start date',
          reviewedAt: new Date(),
        },
      });

      await transitionLeaveStatus(tx, {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: LeaveApplicationStatus.APPROVED,
        toStatus: LeaveApplicationStatus.CANCELLED,
        actorId: auth.userId,
        comment: `Cancelled by employee: ${input.reason}`,
      });

      await reverseLeaveConsumption(tx, {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        actorId: auth.userId,
        idempotencyKey: `direct-cancel:${leave.id}:${idempotencyKey}`,
        reason: `Reversal on cancellation of ${leave.referenceNumber}: ${input.reason}`,
      });

      await recordAuditLog(tx, {
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'LEAVE_APPLICATION_CANCELLED',
        entityType: 'leave_application',
        entityId: leave.id,
        oldValues: { status: LeaveApplicationStatus.APPROVED },
        newValues: { status: LeaveApplicationStatus.CANCELLED },
        reason: input.reason,
        requestId: meta.requestId,
      });

      const full = await tx.leaveApplication.findUnique({
        where: { id: leave.id },
        include: leaveDetailInclude,
      });

      return {
        application: serializeLeave(full, false),
        replayed: false,
        directCancelled: true,
        notifyApproverIds: [] as string[],
      };
    }

    // Ongoing/past leave or approval-required mode: route for approval
    await tx.leaveCancellationRequest.create({
      data: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        requestedById: auth.userId,
        reason: input.reason,
        status: LeaveChangeRequestStatus.PENDING,
      },
    });

    await transitionLeaveStatus(tx, {
      organizationId: auth.organizationId,
      leaveApplicationId: leave.id,
      fromStatus: LeaveApplicationStatus.APPROVED,
      toStatus: LeaveApplicationStatus.CANCELLATION_REQUESTED,
      actorId: auth.userId,
      comment: `Cancellation requested: ${input.reason}`,
    });

    const workflowSnapshot = (leave.workflowSnapshotJson ?? { steps: [] }) as unknown as WorkflowSnapshot;
    const orderedSteps = Array.from(
      new Set((workflowSnapshot.steps ?? []).map((s) => s.stepOrder)),
    ).sort((a, b) => a - b);
    const firstStepOrder = orderedSteps[0] ?? 1;
    const firstSteps = (workflowSnapshot.steps ?? []).filter((s) => s.stepOrder === firstStepOrder);

    let assignments: Array<{ assignedApproverId: string }> = [];
    if (firstSteps.length > 0) {
      assignments = await createAssignmentsForStepOrder(tx, {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        leaveTypeId: leave.leaveTypeId,
        applicant: leave.employee,
        stepsForOrder: firstSteps,
        stepOrder: firstStepOrder,
        now: new Date(),
      });
    } else {
      const fallbackApprovers = await resolveApproverUserIds(
        tx,
        auth.organizationId,
        leave.employee,
        ApproverType.REPORTING_MANAGER,
        null,
      );
      const created = await tx.approvalAssignment.create({
        data: {
          organizationId: auth.organizationId,
          leaveApplicationId: leave.id,
          stepOrder: 1,
          assignedApproverId: fallbackApprovers[0]!,
          status: ApprovalAssignmentStatus.PENDING,
        },
      });
      assignments = [created];
    }

    await transitionLeaveStatus(tx, {
      organizationId: auth.organizationId,
      leaveApplicationId: leave.id,
      fromStatus: LeaveApplicationStatus.CANCELLATION_REQUESTED,
      toStatus: LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
      actorId: auth.userId,
      approvalStep: firstStepOrder,
      comment: 'Cancellation routed for approval',
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_CANCELLATION_REQUESTED',
      entityType: 'leave_application',
      entityId: leave.id,
      oldValues: { status: LeaveApplicationStatus.APPROVED },
      newValues: { status: LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL },
      reason: input.reason,
      requestId: meta.requestId,
    });

    const full = await tx.leaveApplication.findUnique({
      where: { id: leave.id },
      include: leaveDetailInclude,
    });

    return {
      application: serializeLeave(full, false),
      replayed: false,
      directCancelled: false,
      notifyApproverIds: assignments.map((a) => a.assignedApproverId),
    };
  });

  if (!txResult.replayed) {
    if (txResult.directCancelled) {
      await dispatchNotification({
        organizationId: auth.organizationId,
        eventKey: NOTIFICATION_EVENTS.LEAVE_CANCELLED,
        dedupeKey: `leave-cancelled:${txResult.application.id}:${auth.userId}`,
        recipient: {
          userId: auth.userId,
          email: txResult.application.employee.officialEmail,
          name: txResult.application.employee.legalName,
        },
        variables: {
          referenceNumber: txResult.application.referenceNumber,
          leaveTypeName: txResult.application.leaveType.name,
          startDate: txResult.application.startDate,
          endDate: txResult.application.endDate,
          reason: input.reason,
        },
        entityType: 'leave_application',
        entityId: txResult.application.id,
      });
    } else if (txResult.notifyApproverIds.length > 0) {
      const approvers = await prisma.user.findMany({
        where: { id: { in: txResult.notifyApproverIds } },
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true } },
        },
      });
      await dispatchManyNotifications(
        approvers.map((u) => ({
          organizationId: auth.organizationId,
          eventKey: NOTIFICATION_EVENTS.CANCELLATION_REQUESTED,
          dedupeKey: `cancel-req:${txResult.application.id}:${u.id}:${Date.now()}`,
          recipient: {
            userId: u.id,
            email: u.officialEmail,
            name: u.employeeProfile?.legalName ?? u.officialEmail,
          },
          variables: {
            referenceNumber: txResult.application.referenceNumber,
            applicantName: txResult.application.employee.legalName,
            startDate: txResult.application.startDate,
            endDate: txResult.application.endDate,
            reason: input.reason,
          },
          entityType: 'leave_application',
          entityId: txResult.application.id,
        })),
      );
    }
  }

  return txResult.application;
}

export async function requestLeaveModification(
  auth: AuthContext,
  leaveId: string,
  input: z.infer<typeof modifyLeaveSchema>,
  meta: { requestId?: string },
) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }
  const employeeId = auth.employeeProfileId;

  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT id FROM leave_applications
      WHERE id = ${leaveId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;

    const leave = await tx.leaveApplication.findFirst({
      where: { id: leaveId, organizationId: auth.organizationId },
      include: {
        days: { orderBy: { date: 'asc' } },
        leaveType: { select: { id: true, name: true, code: true } },
        employee: {
          select: {
            id: true,
            userId: true,
            legalName: true,
            officialEmail: true,
            departmentId: true,
            locationId: true,
          },
        },
      },
    });
    if (!leave) throw new NotFoundError('Leave application not found');
    if (leave.employeeId !== employeeId) {
      throw new ForbiddenError('You can only request modifications on your own leave applications');
    }
    if (leave.status !== LeaveApplicationStatus.APPROVED) {
      throw new ConflictError(
        `Only APPROVED leave applications can be modified (current status: '${leave.status}')`,
        ERROR_CODES.CONFLICT,
      );
    }

    const existingPendingMod = await tx.leaveModificationRequest.findFirst({
      where: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        status: LeaveChangeRequestStatus.PENDING,
      },
    });
    if (existingPendingMod) {
      throw new ConflictError('A modification request is already pending for this leave application');
    }

    const targetLeaveTypeId = input.leaveTypeId ?? leave.leaveTypeId;
    const ctx = await resolveCalculationContext(
      tx,
      auth.organizationId,
      employeeId,
      targetLeaveTypeId,
      input.startDate,
      input.endDate,
      leave.id,
    );

    const account = await ensureAndLockBalanceAccount(
      tx,
      auth.organizationId,
      employeeId,
      ctx.leaveType.id,
      ctx.leaveYear,
    );

    // When modifying the same leave type & year, current approved deduction will be reversed first
    const refundableUnits =
      ctx.leaveType.id === leave.leaveTypeId && ctx.leaveYear === leave.leaveYear
        ? Number(leave.deductibleUnits)
        : 0;

    const calc = runCalculationFromContext(ctx, {
      startDate: input.startDate,
      endDate: input.endDate,
      startHalf: input.startHalf,
      endHalf: input.endHalf,
      startTime: input.startTime,
      endTime: input.endTime,
      currentAvailableBalance: account.availableBalance + refundableUnits,
      hasAttachment: true,
    });

    if (!calc.valid) {
      throw new BusinessRuleError(calc.errors[0]?.message ?? 'Proposed leave dates failed validation', {
        errors: calc.errors,
      });
    }

    const originalSnapshotJson = {
      leaveTypeId: leave.leaveTypeId,
      leaveTypeName: leave.leaveType.name,
      leaveYear: leave.leaveYear,
      startDate: dateToIsoUtc(leave.startDate),
      endDate: dateToIsoUtc(leave.endDate),
      startHalf: leave.startHalf,
      endHalf: leave.endHalf,
      startTime: leave.startTime,
      endTime: leave.endTime,
      calendarDays: leave.calendarDays,
      workingDays: Number(leave.workingDays),
      weekendDays: leave.weekendDays,
      holidayDays: leave.holidayDays,
      sandwichDays: leave.sandwichDays,
      requestedUnits: Number(leave.requestedUnits),
      deductibleUnits: Number(leave.deductibleUnits),
      days: leave.days.map((d) => ({
        date: dateToIsoUtc(d.date),
        dayType: d.dayType,
        unitValue: Number(d.unitValue),
        isHalfDay: d.isHalfDay,
        hours: d.hours !== null ? Number(d.hours) : null,
      })),
    };

    const proposedChangesJson = {
      leaveTypeId: ctx.leaveType.id,
      leaveTypeName: ctx.leaveType.name,
      policyVersionId: ctx.activeVersion.id,
      leaveYear: calc.leaveYear,
      timezone: calc.timezone,
      startDate: input.startDate,
      endDate: input.endDate,
      startHalf: input.startHalf,
      endHalf: input.endHalf,
      startTime: input.startTime ?? null,
      endTime: input.endTime ?? null,
      calendarDays: calc.calendarDays,
      workingDays: calc.workingDays,
      weekendDays: calc.weekendDays,
      holidayDays: calc.holidayDays,
      sandwichDays: calc.sandwichDays,
      requestedUnits: calc.requestedUnits,
      deductibleUnits: calc.deductibleUnits,
      handoverNotes: input.handoverNotes !== undefined ? input.handoverNotes : leave.handoverNotes,
      contactDetails: input.contactDetails !== undefined ? input.contactDetails : leave.contactDetails,
      days: calc.days,
    };

    const modReq = await tx.leaveModificationRequest.create({
      data: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        requestedById: auth.userId,
        originalSnapshotJson: originalSnapshotJson as unknown as Prisma.InputJsonValue,
        proposedChangesJson: proposedChangesJson as unknown as Prisma.InputJsonValue,
        reason: input.reason,
        status: LeaveChangeRequestStatus.PENDING,
      },
    });

    await tx.leaveApplicationHistory.create({
      data: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: leave.status,
        actorId: auth.userId,
        comment: `Modification requested (${input.startDate} → ${input.endDate}, ${calc.deductibleUnits}d): ${input.reason}`,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_MODIFICATION_REQUESTED',
      entityType: 'leave_modification_request',
      entityId: modReq.id,
      oldValues: originalSnapshotJson,
      newValues: { leaveApplicationId: leave.id, proposed: proposedChangesJson },
      reason: input.reason,
      requestId: meta.requestId,
    });

    // Determine approver(s) from workflow snapshot step 1 for notification
    const workflowSnapshot = (leave.workflowSnapshotJson ?? { steps: [] }) as unknown as WorkflowSnapshot;
    const firstStep = workflowSnapshot.steps?.[0];
    let approverUserIds = await resolveApproverUserIds(
      tx,
      auth.organizationId,
      leave.employee,
      firstStep?.approverType ?? 'REPORTING_MANAGER',
      firstStep?.approverRefId ?? null,
    );
    const delegatedIds: string[] = [];
    for (const uid of approverUserIds) {
      const del = await resolveDelegatedApprover(
        tx,
        auth.organizationId,
        uid,
        leave.employee.userId,
        ctx.leaveType.id,
      );
      delegatedIds.push(del.assignedApproverId);
    }

    return {
      modReq,
      referenceNumber: leave.referenceNumber,
      applicantName: leave.employee.legalName,
      proposedStartDate: input.startDate,
      proposedEndDate: input.endDate,
      proposedUnits: calc.deductibleUnits,
      notifyUserIds: Array.from(new Set(delegatedIds)),
    };
  });

  if (txResult.notifyUserIds.length > 0) {
    const approvers = await prisma.user.findMany({
      where: { id: { in: txResult.notifyUserIds } },
      select: {
        id: true,
        officialEmail: true,
        employeeProfile: { select: { legalName: true } },
      },
    });
    await dispatchManyNotifications(
      approvers.map((u) => ({
        organizationId: auth.organizationId,
        eventKey: NOTIFICATION_EVENTS.MODIFICATION_REQUESTED,
        dedupeKey: `mod-req:${txResult.modReq.id}:${u.id}`,
        recipient: {
          userId: u.id,
          email: u.officialEmail,
          name: u.employeeProfile?.legalName ?? u.officialEmail,
        },
        variables: {
          referenceNumber: txResult.referenceNumber,
          applicantName: txResult.applicantName,
          proposedStartDate: txResult.proposedStartDate,
          proposedEndDate: txResult.proposedEndDate,
          proposedUnits: txResult.proposedUnits,
          reason: input.reason,
        },
        entityType: 'leave_application',
        entityId: leaveId,
      })),
    );
  }

  return txResult.modReq;
}

export async function listPendingModificationRequests(auth: AuthContext, scope: DataScope) {
  const effectiveScope = scope === DataScope.SELF ? DataScope.TEAM : scope;
  const scopeFilter = buildEmployeeScopeFilter(auth, effectiveScope);

  const items = await prisma.leaveModificationRequest.findMany({
    where: {
      organizationId: auth.organizationId,
      status: LeaveChangeRequestStatus.PENDING,
      leaveApplication: {
        employee: {
          AND: [
            scopeFilter,
            ...(auth.employeeProfileId ? [{ id: { not: auth.employeeProfileId } }] : []),
          ],
        },
      },
    },
    include: {
      leaveApplication: {
        include: {
          leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
          employee: {
            select: {
              id: true,
              employeeId: true,
              legalName: true,
              officialEmail: true,
              department: { select: { name: true, code: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return items;
}

export async function approveModificationRequest(
  auth: AuthContext,
  scope: DataScope,
  requestId: string,
  comment: string | undefined,
  idempotencyKey: string,
  meta: { requestId?: string },
) {
  const txResult = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM leave_modification_requests
      WHERE id = ${requestId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new NotFoundError('Modification request not found');
    }

    const modReq = await tx.leaveModificationRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: {
        leaveApplication: {
          include: {
            employee: {
              select: {
                id: true,
                userId: true,
                legalName: true,
                officialEmail: true,
                departmentId: true,
                locationId: true,
              },
            },
          },
        },
      },
    });

    if (modReq.status === LeaveChangeRequestStatus.APPROVED) {
      return {
        replayed: true,
        modReq,
        leave: modReq.leaveApplication,
      };
    }

    if (modReq.status !== LeaveChangeRequestStatus.PENDING) {
      throw new ConflictError(`Modification request has already been processed (${modReq.status})`);
    }

    const leave = modReq.leaveApplication;
    if (leave.employee.userId === auth.userId) {
      throw new ForbiddenError('Self-approval of your own modification request is prohibited');
    }

    // Enforce scope unless ORG scope
    if (scope !== DataScope.ORGANIZATION) {
      const allowed = await tx.employeeProfile.findFirst({
        where: {
          id: leave.employee.id,
          organizationId: auth.organizationId,
          AND: [buildEmployeeScopeFilter(auth, scope === DataScope.SELF ? DataScope.TEAM : scope)],
        },
        select: { id: true },
      });
      if (!allowed) {
        throw new ForbiddenError('Access denied outside your authorized approval scope');
      }
    }

    await tx.$executeRaw`
      SELECT id FROM leave_applications
      WHERE id = ${leave.id}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;

    const proposed = modReq.proposedChangesJson as {
      leaveTypeId: string;
      leaveTypeName: string;
      policyVersionId: string;
      leaveYear: number;
      timezone: string;
      startDate: string;
      endDate: string;
      startHalf: any;
      endHalf: any;
      startTime: string | null;
      endTime: string | null;
      calendarDays: number;
      workingDays: number;
      weekendDays: number;
      holidayDays: number;
      sandwichDays: number;
      requestedUnits: number;
      deductibleUnits: number;
      handoverNotes: string | null;
      contactDetails: string | null;
      days: Array<{
        date: string;
        dayType: any;
        unitValue: number;
        isHalfDay: boolean;
        hours: number | null;
      }>;
    };

    // Re-check date overlap excluding self before committing modification
    const overlap = await tx.leaveApplication.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeId: leave.employeeId,
        id: { not: leave.id },
        status: { notIn: [...TERMINAL_OR_INACTIVE_LEAVE_STATUSES] as LeaveApplicationStatus[] },
        startDate: { lte: new Date(`${proposed.endDate}T00:00:00.000Z`) },
        endDate: { gte: new Date(`${proposed.startDate}T00:00:00.000Z`) },
      },
      select: { referenceNumber: true },
    });
    if (overlap) {
      throw new ConflictError(
        `Proposed modification overlaps with existing leave ${overlap.referenceNumber}`,
      );
    }

    // 1. Reverse old CONSUME transaction(s)
    await reverseLeaveConsumption(tx, {
      organizationId: auth.organizationId,
      leaveApplicationId: leave.id,
      actorId: auth.userId,
      idempotencyKey: `mod-approve-reverse:${modReq.id}:${idempotencyKey}`,
      reason: `Reversal for approved modification of ${leave.referenceNumber}`,
    });

    // 2. Replace day breakdown and update leave application with proposed calculation
    await tx.leaveApplicationDay.deleteMany({ where: { leaveApplicationId: leave.id } });

    const updatedLeave = await tx.leaveApplication.update({
      where: { id: leave.id },
      data: {
        leaveTypeId: proposed.leaveTypeId,
        policyVersionId: proposed.policyVersionId,
        leaveYear: proposed.leaveYear,
        timezone: proposed.timezone,
        startDate: new Date(`${proposed.startDate}T00:00:00.000Z`),
        endDate: new Date(`${proposed.endDate}T00:00:00.000Z`),
        startHalf: proposed.startHalf,
        endHalf: proposed.endHalf,
        startTime: proposed.startTime,
        endTime: proposed.endTime,
        calendarDays: proposed.calendarDays,
        workingDays: proposed.workingDays,
        weekendDays: proposed.weekendDays,
        holidayDays: proposed.holidayDays,
        sandwichDays: proposed.sandwichDays,
        requestedUnits: proposed.requestedUnits,
        deductibleUnits: proposed.deductibleUnits,
        handoverNotes: proposed.handoverNotes,
        contactDetails: proposed.contactDetails,
        days: {
          create: proposed.days.map((d) => ({
            date: new Date(`${d.date}T00:00:00.000Z`),
            dayType: d.dayType,
            unitValue: d.unitValue,
            isHalfDay: d.isHalfDay,
            hours: d.hours,
          })),
        },
      },
    });

    // 3. Post new CONSUME ledger entry under lock
    const policySnapshot = (leave.policySnapshotJson ?? {}) as { maxNegativeBalance?: number };
    if (proposed.deductibleUnits > 0) {
      await postLedgerTransaction(tx, {
        organizationId: auth.organizationId,
        employeeId: leave.employeeId,
        leaveTypeId: proposed.leaveTypeId,
        leaveYear: proposed.leaveYear,
        leaveApplicationId: leave.id,
        txType: LedgerTxType.CONSUME,
        amount: proposed.deductibleUnits,
        idempotencyKey: `mod-approve-consume:${modReq.id}:${idempotencyKey}`,
        reason: `Consume balance for modified leave ${leave.referenceNumber}`,
        actorId: auth.userId,
        maxNegativeBalance: Number(policySnapshot.maxNegativeBalance ?? 0),
      });
    }

    const cleanComment = comment?.trim() || null;
    const updatedMod = await tx.leaveModificationRequest.update({
      where: { id: modReq.id },
      data: {
        status: LeaveChangeRequestStatus.APPROVED,
        reviewedById: auth.userId,
        reviewComment: cleanComment,
        reviewedAt: new Date(),
      },
    });

    await tx.leaveApplicationHistory.create({
      data: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: leave.status,
        actorId: auth.userId,
        comment: cleanComment
          ? `Modification approved (${proposed.startDate} → ${proposed.endDate}): ${cleanComment}`
          : `Modification approved (${proposed.startDate} → ${proposed.endDate})`,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_MODIFICATION_APPROVED',
      entityType: 'leave_modification_request',
      entityId: modReq.id,
      oldValues: modReq.originalSnapshotJson,
      newValues: { leaveApplicationId: leave.id, proposed, comment: cleanComment },
      reason: cleanComment,
      requestId: meta.requestId,
    });

    return {
      replayed: false,
      modReq: updatedMod,
      leave: {
        ...updatedLeave,
        employee: leave.employee,
      },
      comment: cleanComment,
    };
  });

  if (!txResult.replayed) {
    await dispatchNotification({
      organizationId: auth.organizationId,
      eventKey: NOTIFICATION_EVENTS.MODIFICATION_DECISION,
      dedupeKey: `mod-decision:${txResult.modReq.id}:approved`,
      recipient: {
        userId: txResult.leave.employee.userId,
        email: txResult.leave.employee.officialEmail,
        name: txResult.leave.employee.legalName,
      },
      variables: {
        referenceNumber: txResult.leave.referenceNumber,
        decision: 'approved',
        comment: txResult.comment ?? 'Dates and balance ledger have been updated.',
      },
      entityType: 'leave_application',
      entityId: txResult.leave.id,
    });
  }

  return txResult.modReq;
}

export async function rejectModificationRequest(
  auth: AuthContext,
  scope: DataScope,
  requestId: string,
  reason: string,
  meta: { requestId?: string },
) {
  const txResult = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM leave_modification_requests
      WHERE id = ${requestId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new NotFoundError('Modification request not found');
    }

    const modReq = await tx.leaveModificationRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: {
        leaveApplication: {
          include: {
            employee: {
              select: {
                id: true,
                userId: true,
                legalName: true,
                officialEmail: true,
              },
            },
          },
        },
      },
    });

    if (modReq.status !== LeaveChangeRequestStatus.PENDING) {
      throw new ConflictError(`Modification request has already been processed (${modReq.status})`);
    }

    const leave = modReq.leaveApplication;
    if (leave.employee.userId === auth.userId) {
      throw new ForbiddenError('Self-rejection of your own modification request is prohibited');
    }

    if (scope !== DataScope.ORGANIZATION) {
      const allowed = await tx.employeeProfile.findFirst({
        where: {
          id: leave.employee.id,
          organizationId: auth.organizationId,
          AND: [buildEmployeeScopeFilter(auth, scope === DataScope.SELF ? DataScope.TEAM : scope)],
        },
        select: { id: true },
      });
      if (!allowed) {
        throw new ForbiddenError('Access denied outside your authorized approval scope');
      }
    }

    const cleanReason = reason.trim();
    const updatedMod = await tx.leaveModificationRequest.update({
      where: { id: modReq.id },
      data: {
        status: LeaveChangeRequestStatus.REJECTED,
        reviewedById: auth.userId,
        reviewComment: cleanReason,
        reviewedAt: new Date(),
      },
    });

    await tx.leaveApplicationHistory.create({
      data: {
        organizationId: auth.organizationId,
        leaveApplicationId: leave.id,
        fromStatus: leave.status,
        toStatus: leave.status,
        actorId: auth.userId,
        comment: `Modification rejected: ${cleanReason}`,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_MODIFICATION_REJECTED',
      entityType: 'leave_modification_request',
      entityId: modReq.id,
      newValues: { leaveApplicationId: leave.id, status: LeaveChangeRequestStatus.REJECTED },
      reason: cleanReason,
      requestId: meta.requestId,
    });

    return { modReq: updatedMod, leave, reason: cleanReason };
  });

  await dispatchNotification({
    organizationId: auth.organizationId,
    eventKey: NOTIFICATION_EVENTS.MODIFICATION_DECISION,
    dedupeKey: `mod-decision:${txResult.modReq.id}:rejected`,
    recipient: {
      userId: txResult.leave.employee.userId,
      email: txResult.leave.employee.officialEmail,
      name: txResult.leave.employee.legalName,
    },
    variables: {
      referenceNumber: txResult.leave.referenceNumber,
      decision: 'rejected',
      comment: txResult.reason,
    },
    entityType: 'leave_application',
    entityId: txResult.leave.id,
  });

  return txResult.modReq;
}
