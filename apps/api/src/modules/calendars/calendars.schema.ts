import { z } from 'zod';
import { HOLIDAY_TYPES, SCHEDULE_TYPES } from '@elms/shared';

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const workingCalendarDaySchema = z.object({
  dayIndex: z.number().int().min(0).max(30),
  isWorking: z.boolean(),
  startTime: z.string().regex(timeRegex).nullable().optional(),
  endTime: z.string().regex(timeRegex).nullable().optional(),
  breakMinutes: z.number().int().min(0).max(240).default(60),
  isHalfDay: z.boolean().default(false),
});

export const createWorkingCalendarSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .toUpperCase()
    .regex(/^[A-Z0-9_-]+$/),
  scheduleType: z.enum(SCHEDULE_TYPES).default('MON_FRI'),
  hoursPerDay: z.number().min(1).max(24).default(8),
  cycleLengthDays: z.number().int().min(1).max(31).default(7),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  days: z.array(workingCalendarDaySchema).min(1),
});

export const updateWorkingCalendarSchema = createWorkingCalendarSchema.omit({ code: true }).partial();

export const createHolidayCalendarSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .toUpperCase()
    .regex(/^[A-Z0-9_-]+$/),
  year: z.number().int().min(2000).max(2100),
  locationId: z.string().uuid().nullable().optional(),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const updateHolidayCalendarSchema = createHolidayCalendarSchema.omit({ code: true, year: true }).partial();

export const createHolidaySchema = z.object({
  name: z.string().trim().min(2).max(160),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  holidayType: z.enum(HOLIDAY_TYPES).default('PUBLIC'),
  isHalfDay: z.boolean().default(false),
  description: z.string().trim().max(300).nullable().optional(),
});

export const importHolidayCsvSchema = z.object({
  csvContent: z.string().min(5),
  skipErrors: z.boolean().default(false),
});

export const assignCalendarSchema = z.object({
  employeeIds: z.array(z.string().uuid()).optional(),
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

export const calendarHolidayParamsSchema = z.object({
  id: z.string().uuid(),
  holidayId: z.string().uuid(),
});

export const teamCalendarQuerySchema = z.object({
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});
