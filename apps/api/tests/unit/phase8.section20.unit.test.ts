import { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { validateEnvConfig } from '../../src/config/env.js';
import { calculateLeaveBreakdown } from '../../src/engines/leave-calculation/index.js';
import type { LeaveCalculationInput } from '../../src/engines/leave-calculation/types.js';
import {
  generatePrivateSignedUrl,
  sanitizeFileName,
  validateAttachmentUpload,
} from '../../src/utils/storage.js';

function makeBaseInput(overrides: Partial<LeaveCalculationInput> = {}): LeaveCalculationInput {
  return {
    startDate: '2026-06-08',
    endDate: '2026-06-12',
    startHalf: 'FULL',
    endHalf: 'FULL',
    todayIso: '2026-06-01',
    employee: {
      id: 'emp-s20',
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

describe('Phase 8 Unit: Section 20 Edge-Case Matrix & Security Guards', () => {
  it('rejects leave entirely on weekends or holidays (ZERO_WORKING_DAYS)', () => {
    const weekendOnly = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-13', // Saturday
        endDate: '2026-06-14', // Sunday
      }),
    );
    expect(weekendOnly.valid).toBe(false);
    expect(weekendOnly.errors.some((e) => e.code === 'ZERO_WORKING_DAYS')).toBe(true);

    const holidayOnly = calculateLeaveBreakdown(
      makeBaseInput({
        startDate: '2026-06-08',
        endDate: '2026-06-08',
        holidays: [
          { id: 'h-1', name: 'Holiday', date: '2026-06-08', holidayType: 'PUBLIC', isHalfDay: false },
        ],
      }),
    );
    expect(holidayOnly.valid).toBe(false);
    expect(holidayOnly.errors.some((e) => e.code === 'ZERO_WORKING_DAYS')).toBe(true);
  });

  it('enforces maxConsecutiveDays, maxDuration, bookingHorizonDays, and backdate limits', () => {
    const base = makeBaseInput();

    const maxConsec = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-12', // 5 consecutive working days
      policyLeaveType: { ...base.policyLeaveType, maxConsecutiveDays: 3 },
    });
    expect(maxConsec.valid).toBe(false);
    expect(maxConsec.errors.some((e) => e.code === 'EXCEEDS_MAX_CONSECUTIVE_DAYS')).toBe(true);

    const maxDur = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-12',
      policyLeaveType: { ...base.policyLeaveType, maxDuration: 4 },
    });
    expect(maxDur.valid).toBe(false);
    expect(maxDur.errors.some((e) => e.code === 'EXCEEDS_MAX_DURATION')).toBe(true);

    const horizon = calculateLeaveBreakdown({
      ...base,
      todayIso: '2026-06-01',
      startDate: '2026-12-14',
      endDate: '2026-12-15',
      policyLeaveType: { ...base.policyLeaveType, bookingHorizonDays: 90 },
    });
    expect(horizon.valid).toBe(false);
    expect(horizon.errors.some((e) => e.code === 'BOOKING_HORIZON_EXCEEDED')).toBe(true);

    const backdateDisallowed = calculateLeaveBreakdown({
      ...base,
      todayIso: '2026-06-15',
      startDate: '2026-06-10',
      endDate: '2026-06-10',
      leaveType: { ...base.leaveType, allowBackdated: false },
    });
    expect(backdateDisallowed.valid).toBe(false);
    expect(backdateDisallowed.errors.some((e) => e.code === 'BACKDATED_NOT_ALLOWED')).toBe(true);

    const backdateLimit = calculateLeaveBreakdown({
      ...base,
      todayIso: '2026-06-15',
      startDate: '2026-05-01',
      endDate: '2026-05-01',
      policyLeaveType: { ...base.policyLeaveType, backdateLimitDays: 10 },
    });
    expect(backdateLimit.valid).toBe(false);
    expect(backdateLimit.errors.some((e) => e.code === 'BACKDATE_LIMIT_EXCEEDED')).toBe(true);
  });

  it('blocks inactive leave type, suspended employee, dates past lastWorkingDate, and insufficient balance', () => {
    const base = makeBaseInput();

    const inactiveLt = calculateLeaveBreakdown({
      ...base,
      leaveType: { ...base.leaveType, isActive: false },
    });
    expect(inactiveLt.valid).toBe(false);
    expect(inactiveLt.errors.some((e) => e.code === 'LEAVE_TYPE_INACTIVE')).toBe(true);

    const suspendedEmp = calculateLeaveBreakdown({
      ...base,
      employee: { ...base.employee, employmentStatus: 'SUSPENDED' },
    });
    expect(suspendedEmp.valid).toBe(false);
    expect(suspendedEmp.errors.some((e) => e.code === 'INELIGIBLE_EMPLOYMENT_STATUS')).toBe(true);

    const pastLwd = calculateLeaveBreakdown({
      ...base,
      startDate: '2026-06-08',
      endDate: '2026-06-12',
      employee: { ...base.employee, lastWorkingDate: '2026-06-10' },
    });
    expect(pastLwd.valid).toBe(false);
    expect(pastLwd.errors.some((e) => e.code === 'PAST_LAST_WORKING_DATE')).toBe(true);

    const insufficient = calculateLeaveBreakdown({
      ...base,
      currentAvailableBalance: 2,
      startDate: '2026-06-08',
      endDate: '2026-06-12', // 5 working days
    });
    expect(insufficient.valid).toBe(false);
    expect(insufficient.errors.some((e) => e.code === 'INSUFFICIENT_BALANCE')).toBe(true);

    // Negative balance allowed within maxNegativeBalance
    const negAllowed = calculateLeaveBreakdown({
      ...base,
      currentAvailableBalance: 2,
      startDate: '2026-06-08',
      endDate: '2026-06-12',
      leaveType: { ...base.leaveType, allowNegativeBalance: true },
      policyLeaveType: { ...base.policyLeaveType, maxNegativeBalance: 5 },
    });
    expect(negAllowed.valid).toBe(true);
    expect(negAllowed.projectedBalanceAfter).toBe(-3);
  });

  it('calculates leave spanning Dec 31 -> Jan 1 year boundary accurately', () => {
    const yearBoundary = calculateLeaveBreakdown(
      makeBaseInput({
        todayIso: '2026-12-20',
        startDate: '2026-12-30', // Wed
        endDate: '2027-01-04', // Mon
        holidays: [
          { id: 'h-ny', name: 'New Year 2027', date: '2027-01-01', holidayType: 'PUBLIC', isHalfDay: false },
        ],
      }),
    );
    expect(yearBoundary.valid).toBe(true);
    // Dec 30 (W), Dec 31 (W), Jan 1 (Holiday), Jan 2 (Sat), Jan 3 (Sun), Jan 4 (W) => 3 working days
    expect(yearBoundary.workingDays).toBe(3);
    expect(yearBoundary.holidayDays).toBe(1);
    expect(yearBoundary.weekendDays).toBe(2);
  });

  it('enforces upload magic bytes, size bounds, filename sanitization, and S3 presigned URL generation', async () => {
    expect(sanitizeFileName('../../etc/passwd?bad=1')).toBe('passwd_bad_1');

    expect(() =>
      validateAttachmentUpload({
        originalname: 'evil.pdf',
        mimetype: 'application/pdf',
        size: 16,
        buffer: Buffer.from('MZ_NOT_A_PDF_FILE'),
      }),
    ).toThrow(/signature/i);

    expect(() =>
      validateAttachmentUpload({
        originalname: 'empty.pdf',
        mimetype: 'application/pdf',
        size: 0,
        buffer: Buffer.alloc(0),
      }),
    ).toThrow(/between 1 byte/i);

    expect(() =>
      validateAttachmentUpload({
        originalname: 'script.js',
        mimetype: 'application/javascript',
        size: 10,
        buffer: Buffer.from('alert(1)'),
      }),
    ).toThrow(/Unsupported attachment/i);

    const mockS3 = new S3Client({
      region: 'us-east-1',
      endpoint: 'https://s3.us-east-1.amazonaws.com',
      credentials: { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' },
    });
    const signed = await generatePrivateSignedUrl(
      'org-1/leave-1/note.pdf',
      'doctor note.pdf',
      'application/pdf',
      120,
      mockS3,
      'elms-private-bucket',
    );
    expect(signed.expiresInSeconds).toBe(120);
    expect(signed.signedUrl).toContain('X-Amz-Signature=');
    expect(signed.signedUrl).toContain('X-Amz-Expires=120');
    expect(signed.signedUrl).toContain('doctor_note.pdf');
  });

  it('enforces production secrets & seed guards via validateEnvConfig', () => {
    const baseEnv = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db:5432/elms',
      JWT_ACCESS_SECRET: 'a-very-strong-access-secret-key-32-chars-minimum',
      JWT_REFRESH_SECRET: 'b-very-strong-refresh-secret-key-32-chars-minimum',
      COOKIE_SECRET: 'c-very-strong-cookie-secret-key-32-chars-minimum',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      ALLOW_DEV_SEED: 'false',
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'elms-prod-private',
      S3_ACCESS_KEY_ID: 'prod-key',
      S3_SECRET_ACCESS_KEY: 'prod-secret',
    };

    expect(validateEnvConfig(baseEnv).NODE_ENV).toBe('production');

    // Rejects ALLOW_DEV_SEED=true in production
    expect(() => validateEnvConfig({ ...baseEnv, ALLOW_DEV_SEED: 'true' })).toThrow();

    // Rejects identical access & refresh secrets in production
    expect(() =>
      validateEnvConfig({ ...baseEnv, JWT_REFRESH_SECRET: baseEnv.JWT_ACCESS_SECRET }),
    ).toThrow();

    // Rejects S3 driver without bucket/credentials
    expect(() => validateEnvConfig({ ...baseEnv, S3_BUCKET: '' })).toThrow();
  });
});
