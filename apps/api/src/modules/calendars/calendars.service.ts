import { DataScope, LeaveApplicationStatus } from '@prisma/client';
import { ERROR_CODES, PERMISSIONS } from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { buildEmployeeScopeFilter, canReadSensitiveForEmployee } from '../../utils/scope.js';
import { dateToIsoUtc } from '../../engines/leave-calculation/index.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { parseHolidayCsv } from './calendars.csv.js';
import type {
  assignCalendarSchema,
  createHolidayCalendarSchema,
  createHolidaySchema,
  createWorkingCalendarSchema,
  teamCalendarQuerySchema,
  updateHolidayCalendarSchema,
  updateWorkingCalendarSchema,
} from './calendars.schema.js';

export async function listWorkingCalendars(organizationId: string) {
  return prisma.workingCalendar.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    include: {
      days: { orderBy: { dayIndex: 'asc' } },
      _count: { select: { employees: true } },
    },
  });
}

export async function createWorkingCalendar(
  auth: AuthContext,
  input: z.infer<typeof createWorkingCalendarSchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.workingCalendar.findFirst({
    where: { organizationId: auth.organizationId, code: input.code },
  });
  if (existing) {
    throw new ConflictError(`Working calendar '${input.code}' already exists`, ERROR_CODES.DUPLICATE_RECORD);
  }

  return prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.workingCalendar.updateMany({
        where: { organizationId: auth.organizationId, isDefault: true },
        data: { isDefault: false },
      });
    }
    const created = await tx.workingCalendar.create({
      data: {
        organizationId: auth.organizationId,
        name: input.name,
        code: input.code,
        scheduleType: input.scheduleType,
        hoursPerDay: input.hoursPerDay,
        cycleLengthDays: input.cycleLengthDays,
        isDefault: input.isDefault,
        isActive: input.isActive,
        days: { create: input.days },
      },
      include: { days: { orderBy: { dayIndex: 'asc' } } },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WORKING_CALENDAR_CREATED',
      entityType: 'working_calendar',
      entityId: created.id,
      newValues: created,
      requestId: meta.requestId,
    });
    return created;
  });
}

export async function updateWorkingCalendar(
  auth: AuthContext,
  id: string,
  input: z.infer<typeof updateWorkingCalendarSchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.workingCalendar.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
    include: { days: true },
  });
  if (!existing) throw new NotFoundError('Working calendar not found');

  const { days, ...fields } = input;
  return prisma.$transaction(async (tx) => {
    if (fields.isDefault) {
      await tx.workingCalendar.updateMany({
        where: { organizationId: auth.organizationId, isDefault: true, id: { not: existing.id } },
        data: { isDefault: false },
      });
    }
    if (days) {
      await tx.workingCalendarDay.deleteMany({ where: { workingCalendarId: existing.id } });
    }
    const updated = await tx.workingCalendar.update({
      where: { id: existing.id },
      data: {
        ...fields,
        ...(days ? { days: { create: days } } : {}),
      },
      include: { days: { orderBy: { dayIndex: 'asc' } } },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WORKING_CALENDAR_UPDATED',
      entityType: 'working_calendar',
      entityId: updated.id,
      oldValues: existing,
      newValues: updated,
      requestId: meta.requestId,
    });
    return updated;
  });
}

export async function assignWorkingCalendar(
  auth: AuthContext,
  calendarId: string,
  target: z.infer<typeof assignCalendarSchema>,
  meta: { requestId?: string },
) {
  const cal = await prisma.workingCalendar.findFirst({
    where: { id: calendarId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!cal) throw new NotFoundError('Working calendar not found');

  if (!target.employeeIds?.length && !target.departmentId && !target.locationId) {
    throw new BusinessRuleError('Specify employeeIds, departmentId, or locationId');
  }

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.employeeProfile.updateMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        ...(target.employeeIds?.length ? { id: { in: target.employeeIds } } : {}),
        ...(target.departmentId ? { departmentId: target.departmentId } : {}),
        ...(target.locationId ? { locationId: target.locationId } : {}),
      },
      data: { workScheduleId: cal.id },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'WORKING_CALENDAR_ASSIGNED',
      entityType: 'working_calendar',
      entityId: cal.id,
      newValues: { target, updatedCount: updated.count },
      requestId: meta.requestId,
    });
    return updated;
  });

  return { assignedCount: result.count };
}

// --- Holiday Calendars ---

export async function listHolidayCalendars(organizationId: string, year?: number) {
  return prisma.holidayCalendar.findMany({
    where: { organizationId, deletedAt: null, ...(year ? { year } : {}) },
    orderBy: [{ year: 'desc' }, { isDefault: 'desc' }, { name: 'asc' }],
    include: {
      location: { select: { id: true, name: true, code: true } },
      holidays: { orderBy: { date: 'asc' } },
      _count: { select: { employees: true } },
    },
  });
}

export async function createHolidayCalendar(
  auth: AuthContext,
  input: z.infer<typeof createHolidayCalendarSchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.holidayCalendar.findFirst({
    where: { organizationId: auth.organizationId, code: input.code, year: input.year },
  });
  if (existing) {
    throw new ConflictError(
      `Holiday calendar '${input.code}' for ${input.year} already exists`,
      ERROR_CODES.DUPLICATE_RECORD,
    );
  }
  if (input.locationId) {
    const loc = await prisma.location.findFirst({
      where: { id: input.locationId, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!loc) throw new BusinessRuleError('Location not found in organization');
  }

  return prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.holidayCalendar.updateMany({
        where: { organizationId: auth.organizationId, year: input.year, isDefault: true },
        data: { isDefault: false },
      });
    }
    const created = await tx.holidayCalendar.create({
      data: {
        organizationId: auth.organizationId,
        name: input.name,
        code: input.code,
        year: input.year,
        locationId: input.locationId ?? null,
        isDefault: input.isDefault,
        isActive: input.isActive,
      },
      include: { location: true, holidays: true },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_CALENDAR_CREATED',
      entityType: 'holiday_calendar',
      entityId: created.id,
      newValues: created,
      requestId: meta.requestId,
    });
    return created;
  });
}

export async function updateHolidayCalendar(
  auth: AuthContext,
  id: string,
  input: z.infer<typeof updateHolidayCalendarSchema>,
) {
  const existing = await prisma.holidayCalendar.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Holiday calendar not found');
  return prisma.holidayCalendar.update({ where: { id: existing.id }, data: input });
}

export async function addHoliday(
  auth: AuthContext,
  calendarId: string,
  input: z.infer<typeof createHolidaySchema>,
  meta: { requestId?: string },
) {
  const cal = await prisma.holidayCalendar.findFirst({
    where: { id: calendarId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!cal) throw new NotFoundError('Holiday calendar not found');

  return prisma.$transaction(async (tx) => {
    const holiday = await tx.holiday.create({
      data: {
        organizationId: auth.organizationId,
        holidayCalendarId: cal.id,
        name: input.name,
        date: new Date(`${input.date}T00:00:00.000Z`),
        holidayType: input.holidayType,
        isHalfDay: input.isHalfDay,
        description: input.description ?? null,
      },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_ADDED',
      entityType: 'holiday',
      entityId: holiday.id,
      newValues: holiday,
      requestId: meta.requestId,
    });
    return holiday;
  });
}

export async function deleteHoliday(auth: AuthContext, calendarId: string, holidayId: string) {
  const existing = await prisma.holiday.findFirst({
    where: { id: holidayId, holidayCalendarId: calendarId, organizationId: auth.organizationId },
  });
  if (!existing) throw new NotFoundError('Holiday not found');
  await prisma.holiday.delete({ where: { id: existing.id } });
  return { deleted: true };
}

export async function importHolidaysFromCsv(
  auth: AuthContext,
  calendarId: string,
  csvContent: string,
  skipErrors: boolean,
  meta: { requestId?: string },
) {
  const cal = await prisma.holidayCalendar.findFirst({
    where: { id: calendarId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!cal) throw new NotFoundError('Holiday calendar not found');

  const parsed = parseHolidayCsv(csvContent);
  if (parsed.errors.length > 0 && !skipErrors) {
    return {
      importedCount: 0,
      skippedCount: 0,
      errors: parsed.errors,
    };
  }

  let importedCount = 0;
  let skippedCount = 0;

  await prisma.$transaction(async (tx) => {
    for (const row of parsed.validRows) {
      const date = new Date(`${row.date}T00:00:00.000Z`);
      const dup = await tx.holiday.findFirst({
        where: { holidayCalendarId: cal.id, date, name: row.name },
      });
      if (dup) {
        skippedCount++;
        continue;
      }
      await tx.holiday.create({
        data: {
          organizationId: auth.organizationId,
          holidayCalendarId: cal.id,
          name: row.name,
          date,
          holidayType: row.holidayType,
          isHalfDay: row.isHalfDay,
          description: row.description,
        },
      });
      importedCount++;
    }
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAYS_IMPORTED',
      entityType: 'holiday_calendar',
      entityId: cal.id,
      newValues: { importedCount, skippedCount, errorCount: parsed.errors.length },
      requestId: meta.requestId,
    });
  });

  return { importedCount, skippedCount, errors: parsed.errors };
}

export async function assignHolidayCalendar(
  auth: AuthContext,
  calendarId: string,
  target: z.infer<typeof assignCalendarSchema>,
  meta: { requestId?: string },
) {
  const cal = await prisma.holidayCalendar.findFirst({
    where: { id: calendarId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!cal) throw new NotFoundError('Holiday calendar not found');
  if (!target.employeeIds?.length && !target.departmentId && !target.locationId) {
    throw new BusinessRuleError('Specify employeeIds, departmentId, or locationId');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.employeeProfile.updateMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        ...(target.employeeIds?.length ? { id: { in: target.employeeIds } } : {}),
        ...(target.departmentId ? { departmentId: target.departmentId } : {}),
        ...(target.locationId ? { locationId: target.locationId } : {}),
      },
      data: { holidayCalendarId: cal.id },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'HOLIDAY_CALENDAR_ASSIGNED',
      entityType: 'holiday_calendar',
      entityId: cal.id,
      newValues: { target, updatedCount: res.count },
      requestId: meta.requestId,
    });
    return res;
  });

  return { assignedCount: updated.count };
}

export async function getEmployeeVisibleHolidays(auth: AuthContext, year?: number) {
  const targetYear = year ?? new Date().getUTCFullYear();
  let calendarId: string | null = null;

  if (auth.employeeProfileId) {
    const profile = await prisma.employeeProfile.findFirst({
      where: { id: auth.employeeProfileId, organizationId: auth.organizationId },
      select: { holidayCalendarId: true, locationId: true },
    });
    calendarId = profile?.holidayCalendarId ?? null;
    if (!calendarId && profile?.locationId) {
      const locCal = await prisma.holidayCalendar.findFirst({
        where: { organizationId: auth.organizationId, locationId: profile.locationId, year: targetYear, isActive: true },
      });
      calendarId = locCal?.id ?? null;
    }
  }

  if (!calendarId) {
    const defaultCal = await prisma.holidayCalendar.findFirst({
      where: { organizationId: auth.organizationId, year: targetYear, isDefault: true, isActive: true },
    });
    calendarId = defaultCal?.id ?? null;
  }

  if (!calendarId) return { calendar: null, holidays: [] };

  const calendar = await prisma.holidayCalendar.findFirst({
    where: { id: calendarId, organizationId: auth.organizationId },
    include: { holidays: { orderBy: { date: 'asc' } } },
  });
  return {
    calendar: calendar ? { id: calendar.id, name: calendar.name, year: calendar.year } : null,
    holidays: calendar?.holidays ?? [],
  };
}

export async function getTeamCalendar(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof teamCalendarQuerySchema>,
) {
  const fromDate = new Date(`${query.fromDate}T00:00:00.000Z`);
  const toDate = new Date(`${query.toDate}T00:00:00.000Z`);
  if (toDate < fromDate) {
    throw new BusinessRuleError('toDate must be on or after fromDate');
  }

  const scopeFilter = buildEmployeeScopeFilter(auth, scope);
  const sensitiveScope = auth.permissions[PERMISSIONS.LEAVE_READ_SENSITIVE_REASON];
  const hasTeamOrOrgSensitive = Boolean(sensitiveScope && sensitiveScope !== DataScope.SELF);

  const members = await prisma.employeeProfile.findMany({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      AND: [
        scopeFilter,
        ...(query.departmentId ? [{ departmentId: query.departmentId }] : []),
        ...(query.locationId ? [{ locationId: query.locationId }] : []),
      ],
    },
    select: {
      id: true,
      employeeId: true,
      legalName: true,
      department: { select: { id: true, name: true, code: true } },
      location: { select: { id: true, name: true, code: true } },
    },
    orderBy: { legalName: 'asc' },
  });

  const memberIds = members.map((m) => m.id);

  const [leaves, holidays] = await Promise.all([
    memberIds.length
      ? prisma.leaveApplication.findMany({
          where: {
            organizationId: auth.organizationId,
            employeeId: { in: memberIds },
            status: {
              in: [
                LeaveApplicationStatus.APPROVED,
                LeaveApplicationStatus.PENDING_APPROVAL,
                LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
                LeaveApplicationStatus.PENDING_HR_REVIEW,
                LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
                LeaveApplicationStatus.SUBMITTED,
              ],
            },
            startDate: { lte: toDate },
            endDate: { gte: fromDate },
          },
          include: {
            leaveType: {
              select: { id: true, code: true, name: true, displayColor: true, category: true },
            },
            employee: {
              select: {
                id: true,
                employeeId: true,
                legalName: true,
                departmentId: true,
                locationId: true,
              },
            },
          },
          orderBy: { startDate: 'asc' },
        })
      : [],
    prisma.holiday.findMany({
      where: {
        organizationId: auth.organizationId,
        date: { gte: fromDate, lte: toDate },
        holidayCalendar: { isActive: true, deletedAt: null },
      },
      orderBy: { date: 'asc' },
      select: {
        id: true,
        name: true,
        date: true,
        holidayType: true,
        isHalfDay: true,
      },
    }),
  ]);

  return {
    fromDate: query.fromDate,
    toDate: query.toDate,
    sensitiveReasonsMasked: !hasTeamOrOrgSensitive,
    members,
    events: leaves.map((l) => {
      const canSeeReason = canReadSensitiveForEmployee(auth, l.employee);
      return {
        id: l.id,
        referenceNumber: l.referenceNumber,
        employeeId: l.employeeId,
        employee: { id: l.employee.id, employeeId: l.employee.employeeId, legalName: l.employee.legalName },
        leaveType: l.leaveType,
        startDate: dateToIsoUtc(l.startDate),
        endDate: dateToIsoUtc(l.endDate),
        startHalf: l.startHalf,
        endHalf: l.endHalf,
        deductibleUnits: Number(l.deductibleUnits),
        status: l.status,
        reason: canSeeReason ? l.reason : null,
      };
    }),
    holidays: holidays.map((h) => ({
      ...h,
      date: dateToIsoUtc(h.date),
    })),
  };
}

export async function getPersonalCalendar(
  auth: AuthContext,
  query: z.infer<typeof teamCalendarQuerySchema>,
) {
  const fromDate = new Date(`${query.fromDate}T00:00:00.000Z`);
  const toDate = new Date(`${query.toDate}T00:00:00.000Z`);
  if (toDate < fromDate) {
    throw new BusinessRuleError('toDate must be on or after fromDate');
  }

  if (!auth.employeeProfileId) {
    return {
      fromDate: query.fromDate,
      toDate: query.toDate,
      workingDaysOfWeek: [1, 2, 3, 4, 5],
      events: [],
      holidays: [],
    };
  }

  const profile = await prisma.employeeProfile.findFirst({
    where: { id: auth.employeeProfileId, organizationId: auth.organizationId, deletedAt: null },
    select: {
      id: true,
      workScheduleId: true,
      holidayCalendarId: true,
      locationId: true,
    },
  });

  let workingCalendar = profile?.workScheduleId
    ? await prisma.workingCalendar.findFirst({
        where: { id: profile.workScheduleId, organizationId: auth.organizationId, deletedAt: null },
        include: { days: { orderBy: { dayIndex: 'asc' } } },
      })
    : null;

  if (!workingCalendar) {
    workingCalendar = await prisma.workingCalendar.findFirst({
      where: { organizationId: auth.organizationId, isDefault: true, isActive: true, deletedAt: null },
      include: { days: { orderBy: { dayIndex: 'asc' } } },
    });
  }

  let holidayCalendarId = profile?.holidayCalendarId ?? null;
  const year = fromDate.getUTCFullYear();
  if (!holidayCalendarId && profile?.locationId) {
    const locCal = await prisma.holidayCalendar.findFirst({
      where: { organizationId: auth.organizationId, locationId: profile.locationId, year, isActive: true, deletedAt: null },
      select: { id: true },
    });
    holidayCalendarId = locCal?.id ?? null;
  }
  if (!holidayCalendarId) {
    const defCal = await prisma.holidayCalendar.findFirst({
      where: { organizationId: auth.organizationId, year, isDefault: true, isActive: true, deletedAt: null },
      select: { id: true },
    });
    holidayCalendarId = defCal?.id ?? null;
  }

  const [leaves, holidays] = await Promise.all([
    prisma.leaveApplication.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeId: auth.employeeProfileId,
        status: {
          notIn: [LeaveApplicationStatus.DRAFT, LeaveApplicationStatus.WITHDRAWN, LeaveApplicationStatus.EXPIRED],
        },
        startDate: { lte: toDate },
        endDate: { gte: fromDate },
      },
      include: {
        leaveType: { select: { id: true, code: true, name: true, displayColor: true, category: true } },
      },
      orderBy: { startDate: 'asc' },
    }),
    prisma.holiday.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(holidayCalendarId ? { holidayCalendarId } : {}),
        date: { gte: fromDate, lte: toDate },
        holidayCalendar: { isActive: true, deletedAt: null },
      },
      orderBy: { date: 'asc' },
      select: { id: true, name: true, date: true, holidayType: true, isHalfDay: true },
    }),
  ]);

  const workingDaysOfWeek = workingCalendar
    ? workingCalendar.days.filter((d) => d.isWorking).map((d) => d.dayIndex)
    : [1, 2, 3, 4, 5];

  return {
    fromDate: query.fromDate,
    toDate: query.toDate,
    workingDaysOfWeek,
    events: leaves.map((l) => ({
      id: l.id,
      referenceNumber: l.referenceNumber,
      startDate: dateToIsoUtc(l.startDate),
      endDate: dateToIsoUtc(l.endDate),
      startHalf: l.startHalf,
      endHalf: l.endHalf,
      deductibleUnits: Number(l.deductibleUnits),
      status: l.status,
      reason: l.reason,
      leaveType: l.leaveType,
    })),
    holidays: holidays.map((h) => ({
      ...h,
      date: dateToIsoUtc(h.date),
    })),
  };
}
