import { describe, expect, it } from 'vitest';
import {
  applyRounding,
  calculateLeaveBreakdown,
  calculateProratedEntitlement,
  computeLeaveYearBounds,
  resolveEffectiveEntitlement,
  zonedDateTimeToUtcMs,
} from '../../src/engines/leave-calculation/index.js';
import type { LeaveCalculationInput } from '../../src/engines/leave-calculation/types.js';

function makeBaseInput(overrides: Partial<LeaveCalculationInput> = {}): LeaveCalculationInput {
  return {
    startDate: '2026-06-08', // Monday
    endDate: '2026-06-12', // Friday
    startHalf: 'FULL',
    endHalf: 'FULL',
    todayIso: '2026-06-01',
    employee: {
      id: 'emp-1',
      employmentStatus: 'ACTIVE',
      employmentTypeId: 'et-perm',
      joiningDate: '2025-01-15',
      probationEndDate: null,
      lastWorkingDate: null,
      timezone: 'America/New_York',
    },
    workingSchedule: {
      id: 'wc-1',
      name: 'Mon-Fri',
      scheduleType: 'MON_FRI',
      hoursPerDay: 8,
      cycleLengthDays: 7,
      days: [
        { dayIndex: 0, isWorking: false, startTime: null, endTime: null, breakMinutes: 0, isHalfDay: false },
        { dayIndex: 1, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
        { dayIndex: 2, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
        { dayIndex: 3, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
        { dayIndex: 4, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
        { dayIndex: 5, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
        { dayIndex: 6, isWorking: false, startTime: null, endTime: null, breakMinutes: 0, isHalfDay: false },
      ],
    },
    holidays: [],
    leaveType: {
      id: 'lt-annual',
      code: 'ANNUAL',
      name: 'Annual Leave',
      displayColor: '#4f46e5',
      category: 'LEAVE',
      isPaid: true,
      isActive: true,
      allowHalfDay: true,
      allowHourly: true,
      allowNegativeBalance: false,
      allowBackdated: true,
      attachmentRequired: false,
      attachmentThresholdDays: null,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
    },
    policyVersion: {
      id: 'pv-1',
      versionNumber: 1,
      leaveYearType: 'CALENDAR',
      leaveYearStartMonth: 1,
      pendingStrategy: 'RESERVE_ON_SUBMIT',
    },
    policyLeaveType: {
      id: 'plt-1',
      annualEntitlement: 20,
      minDuration: 0.5,
      maxDuration: null,
      maxConsecutiveDays: null,
      advanceNoticeDays: 0,
      bookingHorizonDays: null,
      probationEligible: true,
      maxNegativeBalance: 0,
      backdateLimitDays: 30,
      sandwichRule: { mode: 'DISABLED' },
      approvalWorkflowId: null,
    },
    existingLeaves: [],
    currentAvailableBalance: 20,
    ...overrides,
  };
}

describe('Phase 3 Leave Calculation Engine Unit Tests', () => {
  it('excludes weekends and public holidays under DISABLED sandwich rule', () => {
    const res = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-05', // Fri
        endDate: '2026-06-09', // Tue
        holidays: [
          {
            id: 'h1',
            name: 'Company Holiday',
            date: '2026-06-08', // Mon
            holidayType: 'COMPANY',
            isHalfDay: false,
          },
        ],
      }),
    );

    expect(res.valid).toBe(true);
    expect(res.calendarDays).toBe(5);
    expect(res.workingDays).toBe(2); // Fri + Tue
    expect(res.weekendDays).toBe(2); // Sat + Sun
    expect(res.holidayDays).toBe(1); // Mon
    expect(res.sandwichDays).toBe(0);
    expect(res.deductibleUnits).toBe(2);
    expect(res.projectedBalanceAfter).toBe(18);
  });

  it('supports Mon-Sat half-working Saturday and rotating shift schedules', () => {
    const monSatRes = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-08', // Mon
        endDate: '2026-06-13', // Sat
        workingSchedule: {
          id: 'wc-sat',
          name: 'Mon-Sat',
          scheduleType: 'MON_SAT',
          hoursPerDay: 8,
          cycleLengthDays: 7,
          days: [
            { dayIndex: 0, isWorking: false, startTime: null, endTime: null, breakMinutes: 0, isHalfDay: false },
            { dayIndex: 1, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
            { dayIndex: 2, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
            { dayIndex: 3, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
            { dayIndex: 4, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
            { dayIndex: 5, isWorking: true, startTime: '09:00', endTime: '18:00', breakMinutes: 60, isHalfDay: false },
            { dayIndex: 6, isWorking: true, startTime: '09:00', endTime: '13:00', breakMinutes: 0, isHalfDay: true },
          ],
        },
      }),
    );

    expect(monSatRes.valid).toBe(true);
    expect(monSatRes.workingDays).toBe(5.5);

    // 4-day rotating cycle: days 0,1 working; days 2,3 off
    const rotatingRes = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-08',
        endDate: '2026-06-15', // 8 days = 2 full cycles = 4 working + 4 off
        workingSchedule: {
          id: 'wc-rot',
          name: '4-day Rotating',
          scheduleType: 'ROTATING',
          hoursPerDay: 10,
          cycleLengthDays: 4,
          days: [
            { dayIndex: 0, isWorking: true, startTime: '08:00', endTime: '18:00', breakMinutes: 0, isHalfDay: false },
            { dayIndex: 1, isWorking: true, startTime: '08:00', endTime: '18:00', breakMinutes: 0, isHalfDay: false },
            { dayIndex: 2, isWorking: false, startTime: null, endTime: null, breakMinutes: 0, isHalfDay: false },
            { dayIndex: 3, isWorking: false, startTime: null, endTime: null, breakMinutes: 0, isHalfDay: false },
          ],
        },
      }),
    );
    expect(rotatingRes.valid).toBe(true);
    expect(rotatingRes.workingDays).toBe(4);
    expect(rotatingRes.weekendDays).toBe(4);
  });

  it('applies INTERVENING_WEEKENDS_ONLY and INTERVENING_ALL_NON_WORKING sandwich rules accurately', () => {
    const base = makeBaseInput({
      startDate: '2026-06-05', // Fri
      endDate: '2026-06-09', // Tue
      holidays: [
        {
          id: 'h1',
          name: 'Monday Holiday',
          date: '2026-06-08',
          holidayType: 'PUBLIC',
          isHalfDay: false,
        },
      ],
    });

    const weekendsOnly = calculateLeaveBreakdown({
      ...base,
      policyLeaveType: { ...base.policyLeaveType, sandwichRule: { mode: 'INTERVENING_WEEKENDS_ONLY' } },
    });
    expect(weekendsOnly.sandwichDays).toBe(2); // Sat + Sun
    expect(weekendsOnly.holidayDays).toBe(1); // Mon stays HOLIDAY
    expect(weekendsOnly.requestedUnits).toBe(4);

    const allNonWorking = calculateLeaveBreakdown({
      ...base,
      policyLeaveType: { ...base.policyLeaveType, sandwichRule: { mode: 'INTERVENING_ALL_NON_WORKING' } },
    });
    expect(allNonWorking.sandwichDays).toBe(3); // Sat + Sun + Mon
    expect(allNonWorking.holidayDays).toBe(0);
    expect(allNonWorking.requestedUnits).toBe(5);
  });

  it('handles half-day single and multi-day requests and rejects invalid halves', () => {
    const singleHalf = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-08',
        endDate: '2026-06-08',
        startHalf: 'FIRST_HALF',
        endHalf: 'FIRST_HALF',
      }),
    );
    expect(singleHalf.valid).toBe(true);
    expect(singleHalf.requestedUnits).toBe(0.5);

    const multiHalf = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-08',
        endDate: '2026-06-10',
        startHalf: 'SECOND_HALF',
        endHalf: 'FIRST_HALF',
      }),
    );
    expect(multiHalf.valid).toBe(true);
    expect(multiHalf.requestedUnits).toBe(2); // 0.5 + 1 + 0.5

    const invalidMultiHalf = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-08',
        endDate: '2026-06-10',
        startHalf: 'FIRST_HALF',
        endHalf: 'FULL',
      }),
    );
    expect(invalidMultiHalf.valid).toBe(false);
    expect(invalidMultiHalf.errors[0]?.code).toBe('INVALID_START_HALF');
  });

  it('computes hourly leave across Spring Forward and Fall Back DST transitions in America/New_York', () => {
    const allDaysWorking = Array.from({ length: 7 }, (_, dayIndex) => ({
      dayIndex,
      isWorking: true,
      startTime: '00:00',
      endTime: '23:59',
      breakMinutes: 0,
      isHalfDay: false,
    }));

    // Spring Forward 2026-03-08: 02:00 jumps to 03:00 -> 01:00 to 04:00 is 2 real hours
    const springRes = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-03-08',
        endDate: '2026-03-08',
        todayIso: '2026-03-01',
        startHalf: 'HOURLY',
        endHalf: 'HOURLY',
        startTime: '01:00',
        endTime: '04:00',
        policyLeaveType: { ...makeBaseInput().policyLeaveType, minDuration: 0.125 },
        workingSchedule: {
          id: 'wc-24',
          name: '24h Shift',
          scheduleType: 'CUSTOM',
          hoursPerDay: 8,
          cycleLengthDays: 7,
          days: allDaysWorking,
        },
      }),
    );
    expect(springRes.valid).toBe(true);
    expect(springRes.days[0]?.hours).toBe(2);
    expect(springRes.requestedUnits).toBe(0.25); // 2h / 8h

    // Nonexistent wall time 02:30 on Spring Forward must be rejected
    expect(() => zonedDateTimeToUtcMs('2026-03-08', '02:30', 'America/New_York')).toThrow();

    // Fall Back 2026-11-01: 01:00-02:00 occurs twice -> 00:00 EDT to 03:00 EST is 4 real hours
    const fallRes = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-11-01',
        endDate: '2026-11-01',
        todayIso: '2026-10-25',
        startHalf: 'HOURLY',
        endHalf: 'HOURLY',
        startTime: '00:00',
        endTime: '03:00',
        policyLeaveType: { ...makeBaseInput().policyLeaveType, minDuration: 0.125 },
        workingSchedule: {
          id: 'wc-24',
          name: '24h Shift',
          scheduleType: 'CUSTOM',
          hoursPerDay: 8,
          cycleLengthDays: 7,
          days: allDaysWorking,
        },
      }),
    );
    expect(fallRes.valid).toBe(true);
    expect(fallRes.days[0]?.hours).toBe(4);
    expect(fallRes.requestedUnits).toBe(0.5); // 4h / 8h
  });

  it('enforces validation gates: probation, advance notice, backdating, overlaps (allowing disjoint halves), and attachment threshold', () => {
    // Probation ineligible
    const base = makeBaseInput();
    const probRes = calculateLeaveBreakdown({
      ...base,
      employee: { ...base.employee, employmentStatus: 'PROBATION' },
      policyLeaveType: { ...base.policyLeaveType, probationEligible: false },
    });
    expect(probRes.valid).toBe(false);
    expect(probRes.errors.some((e) => e.code === 'PROBATION_INELIGIBLE')).toBe(true);

    // Advance notice
    const noticeRes = calculateLeaveBreakdown({
      ...base,
      todayIso: '2026-06-07',
      startDate: '2026-06-08',
      endDate: '2026-06-08',
      policyLeaveType: { ...base.policyLeaveType, advanceNoticeDays: 3 },
    });
    expect(noticeRes.errors.some((e) => e.code === 'ADVANCE_NOTICE_REQUIRED')).toBe(true);

    // Disjoint half-days on same date should NOT conflict; identical half-day MUST conflict
    const disjointRes = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-08',
      startHalf: 'SECOND_HALF',
      endHalf: 'SECOND_HALF',
      existingLeaves: [
        {
          id: 'l1',
          referenceNumber: 'LV-2026-AAA111',
          startDate: '2026-06-08',
          endDate: '2026-06-08',
          startHalf: 'FIRST_HALF',
          endHalf: 'FIRST_HALF',
          startTime: null,
          endTime: null,
          status: 'SUBMITTED',
        },
      ],
    });
    expect(disjointRes.valid).toBe(true);

    const overlapRes = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-08',
      startHalf: 'FIRST_HALF',
      endHalf: 'FIRST_HALF',
      existingLeaves: [
        {
          id: 'l1',
          referenceNumber: 'LV-2026-AAA111',
          startDate: '2026-06-08',
          endDate: '2026-06-08',
          startHalf: 'FIRST_HALF',
          endHalf: 'FIRST_HALF',
          startTime: null,
          endTime: null,
          status: 'APPROVED',
        },
      ],
    });
    expect(overlapRes.errors.some((e) => e.code === 'OVERLAPPING_LEAVE')).toBe(true);

    // Attachment threshold
    const attachRes = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-10', // 3 days
      leaveType: { ...base.leaveType, attachmentRequired: true, attachmentThresholdDays: 3 },
    });
    expect(attachRes.attachmentRequiredForRequest).toBe(true);
  });

  it('calculates proration, rounding modes, entitlement overrides, and financial leave year bounds', () => {
    expect(applyRounding(10.37, 'NEAREST_HALF')).toBe(10.5);
    expect(applyRounding(10.37, 'FLOOR_HALF')).toBe(10);
    expect(applyRounding(10.1, 'CEIL_HALF')).toBe(10.5);
    expect(applyRounding(10.37, 'NEAREST_QUARTER')).toBe(10.25);

    const fy = computeLeaveYearBounds('2026-02-15', 'FINANCIAL', 4);
    expect(fy).toEqual({ leaveYear: 2025, startIso: '2025-04-01', endIso: '2026-03-31' });

    const monthlyBeforeCutoff = calculateProratedEntitlement({
      annualEntitlement: 24,
      leaveYearStartIso: '2026-01-01',
      leaveYearEndIso: '2026-12-31',
      joiningDateIso: '2026-07-10',
      prorationMethod: 'MONTHLY_CUTOFF',
      joiningCutoffDay: 15,
      roundingMode: 'NEAREST_HALF',
    });
    expect(monthlyBeforeCutoff).toBe(12); // Jul–Dec = 6 months

    const monthlyAfterCutoff = calculateProratedEntitlement({
      annualEntitlement: 24,
      leaveYearStartIso: '2026-01-01',
      leaveYearEndIso: '2026-12-31',
      joiningDateIso: '2026-07-20',
      prorationMethod: 'MONTHLY_CUTOFF',
      joiningCutoffDay: 15,
      roundingMode: 'NEAREST_HALF',
    });
    expect(monthlyAfterCutoff).toBe(10); // Aug–Dec = 5 months

    const effective = resolveEffectiveEntitlement(
      20,
      [
        { employmentTypeId: null, tenureMinMonths: 36, tenureMaxMonths: null, entitlementDays: 25 },
        { employmentTypeId: 'et-perm', tenureMinMonths: 12, tenureMaxMonths: 35, entitlementDays: 22 },
      ],
      'et-perm',
      '2024-06-01',
      '2026-06-15',
    );
    expect(effective).toBe(22);
  });
});
