import { describe, expect, it } from 'vitest';
import {
  computeCarryForwardExpiryDateIso,
  computeUnusedCarryForwardToExpire,
  computeYearEndCarryForwardAmounts,
} from '../../src/engines/balance-ledger/carry-forward.calc.js';
import { calculateLeaveBreakdown } from '../../src/engines/leave-calculation/index.js';
import type { LeaveCalculationInput } from '../../src/engines/leave-calculation/types.js';
import {
  buildEmployeesXlsx,
  buildImportErrorsCsv,
  getImportTemplateCsv,
  parseCsvText,
  parseXlsxBuffer,
} from '../../src/modules/imports/imports.parser.js';

function makeBaseCalcInput(overrides: Partial<LeaveCalculationInput> = {}): LeaveCalculationInput {
  return {
    startDate: '2026-06-08',
    endDate: '2026-06-10',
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
    currentAvailableBalance: 15,
    ...overrides,
  };
}

describe('Phase 6 Unit Tests: Carry-Forward, Offboarding LWD Gates & Bulk Import Parser', () => {
  it('computes year-end carry-forward caps, expiry dates, and consumption-priority expiry', () => {
    expect(
      computeYearEndCarryForwardAmounts({
        availableBalance: 9.5,
        enabled: true,
        maxCarryForwardDays: 5,
      }),
    ).toEqual({ carryForwardAmount: 5, expiredAmount: 4.5 });

    expect(
      computeYearEndCarryForwardAmounts({
        availableBalance: 4,
        enabled: false,
        maxCarryForwardDays: 5,
      }),
    ).toEqual({ carryForwardAmount: 0, expiredAmount: 4 });

    expect(computeCarryForwardExpiryDateIso('2027-01-01', 3)).toBe('2027-03-31');

    // CARRY_FORWARD_FIRST: 5 carried, 3 consumed => 2 unused CF to expire
    expect(
      computeUnusedCarryForwardToExpire({
        carryForward: 5,
        openingBalance: 0,
        accrued: 10,
        adjusted: 0,
        consumed: 3,
        encashed: 0,
        alreadyExpired: 0,
        availableBalance: 12,
        consumptionPriority: 'CARRY_FORWARD_FIRST',
      }),
    ).toBe(2);

    // CURRENT_FIRST: 5 carried, 10 accrued, 3 consumed => consumed came from current pool, 5 CF remains
    expect(
      computeUnusedCarryForwardToExpire({
        carryForward: 5,
        openingBalance: 0,
        accrued: 10,
        adjusted: 0,
        consumed: 3,
        encashed: 0,
        alreadyExpired: 0,
        availableBalance: 12,
        consumptionPriority: 'CURRENT_FIRST',
      }),
    ).toBe(5);
  });

  it('enforces NOTICE + lastWorkingDate boundaries in leave calculation', () => {
    const base = makeBaseCalcInput();
    // Pre-LWD leave while on NOTICE is allowed
    const preLwd = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-10',
      employee: {
        ...base.employee,
        employmentStatus: 'NOTICE',
        lastWorkingDate: '2026-06-12',
      },
    });
    expect(preLwd.valid).toBe(true);

    // Post-LWD leave while on NOTICE is blocked
    const postLwd = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-11',
      endDate: '2026-06-15',
      employee: {
        ...base.employee,
        employmentStatus: 'NOTICE',
        lastWorkingDate: '2026-06-12',
      },
    });
    expect(postLwd.valid).toBe(false);
    expect(postLwd.errors.some((e) => e.code === 'PAST_LAST_WORKING_DATE')).toBe(true);

    // RESIGNED employee cannot apply at all
    const resigned = calculateLeaveBreakdown({
      ...base,
      employee: { ...base.employee, employmentStatus: 'RESIGNED', lastWorkingDate: '2026-06-12' },
    });
    expect(resigned.valid).toBe(false);
    expect(resigned.errors.some((e) => e.code === 'INELIGIBLE_EMPLOYMENT_STATUS')).toBe(true);
  });

  it('parses CSV & XLSX spreadsheets, builds templates, and formats error CSVs cleanly', async () => {
    const tpl = getImportTemplateCsv('EMPLOYEES');
    const parsedCsv = parseCsvText(tpl.csv);
    expect(parsedCsv.rows.length).toBe(1);
    expect(parsedCsv.rows[0]!.raw.employeeid).toBe('EMP-1001');

    const xlsxBuf = await buildEmployeesXlsx([
      {
        employeeId: 'EMP-2001',
        legalName: 'Maya Lin',
        officialEmail: 'maya@acme.local',
        joiningDate: '2026-06-01',
        lastWorkingDate: '',
        employmentStatus: 'ACTIVE',
        departmentCode: 'ENG',
        designationCode: 'SWE',
        locationCode: 'NYC-HQ',
        employmentTypeCode: 'PERMANENT',
        country: 'United States',
        timezone: 'America/New_York',
        leavePolicyCode: 'STANDARD',
        reportingManagerEmployeeId: 'EMP-0003',
      },
    ]);
    const parsedXlsx = await parseXlsxBuffer(xlsxBuf);
    expect(parsedXlsx.rows.length).toBe(1);
    expect(parsedXlsx.rows[0]!.raw.employeeid).toBe('EMP-2001');
    expect(parsedXlsx.rows[0]!.raw.officialemail).toBe('maya@acme.local');

    await expect(parseXlsxBuffer(Buffer.from('not-a-zip-file'))).rejects.toThrow(/Invalid Excel/);

    const errCsv = buildImportErrorsCsv([
      {
        rowNumber: 3,
        field: 'departmentCode',
        errorMessage: 'Unknown department "XYZ"',
        rawRowJson: { employeeId: 'EMP-9' },
      },
    ]);
    expect(errCsv).toContain('rowNumber,field,errorMessage,rawData');
    expect(errCsv).toContain('3,departmentCode,"Unknown department ""XYZ"""');
  });
});
