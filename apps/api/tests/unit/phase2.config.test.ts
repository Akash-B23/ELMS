import { describe, expect, it } from 'vitest';
import { parseHolidayCsv } from '../../src/modules/calendars/calendars.csv.js';
import { doDateRangesOverlap, resolveEffectivePolicyVersion } from '../../src/modules/policies/policies.resolver.js';

describe('Phase 2 Configuration Unit Tests', () => {
  it('parses valid holiday CSV rows, handles quoted fields, and flags invalid/duplicate rows', () => {
    const csv = [
      'name,date,holidayType,isHalfDay,description',
      '"New Year, Observed",2026-01-02,PUBLIC,false,Observed holiday',
      'Bad Date Row,2026/99/01,PUBLIC,false,Invalid format',
      'Bad Type Row,2026-04-01,INVALID_TYPE,false,',
      '"New Year, Observed",2026-01-02,PUBLIC,false,Duplicate',
      'Company Day,2026-06-15,COMPANY,true,Half day celebration',
    ].join('\n');

    const res = parseHolidayCsv(csv);
    expect(res.validRows).toHaveLength(2);
    expect(res.validRows[0]).toMatchObject({
      name: 'New Year, Observed',
      date: '2026-01-02',
      holidayType: 'PUBLIC',
      isHalfDay: false,
    });
    expect(res.validRows[1]).toMatchObject({
      name: 'Company Day',
      date: '2026-06-15',
      holidayType: 'COMPANY',
      isHalfDay: true,
    });
    expect(res.errors).toHaveLength(3);
    expect(res.errors.map((e) => e.field)).toEqual(['date', 'holidayType', 'date']);
  });

  it('rejects holiday CSV missing required name/date headers', () => {
    const res = parseHolidayCsv('title,day\nTest,2026-01-01');
    expect(res.validRows).toHaveLength(0);
    expect(res.errors[0]?.field).toBe('header');
  });

  it('resolves effective policy versions by target date while ignoring DRAFT versions', () => {
    const versions = [
      {
        id: 'v1',
        versionNumber: 1,
        status: 'ARCHIVED' as const,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        effectiveTo: new Date('2026-06-30T00:00:00Z'),
      },
      {
        id: 'v2',
        versionNumber: 2,
        status: 'ACTIVE' as const,
        effectiveFrom: new Date('2026-07-01T00:00:00Z'),
        effectiveTo: null,
      },
      {
        id: 'v3',
        versionNumber: 3,
        status: 'DRAFT' as const,
        effectiveFrom: new Date('2026-08-01T00:00:00Z'),
        effectiveTo: null,
      },
    ];

    expect(resolveEffectivePolicyVersion(versions, new Date('2026-03-15T00:00:00Z'))?.id).toBe('v1');
    expect(resolveEffectivePolicyVersion(versions, new Date('2026-06-30T00:00:00Z'))?.id).toBe('v1');
    expect(resolveEffectivePolicyVersion(versions, new Date('2026-07-01T00:00:00Z'))?.id).toBe('v2');
    expect(resolveEffectivePolicyVersion(versions, new Date('2026-10-01T00:00:00Z'))?.id).toBe('v2');
    expect(resolveEffectivePolicyVersion(versions, new Date('2025-12-31T00:00:00Z'))).toBeNull();
  });

  it('detects overlapping policy effective date ranges', () => {
    expect(
      doDateRangesOverlap(
        new Date('2026-01-01T00:00:00Z'),
        new Date('2026-06-30T00:00:00Z'),
        new Date('2026-06-30T00:00:00Z'),
        null,
      ),
    ).toBe(true);
    expect(
      doDateRangesOverlap(
        new Date('2026-01-01T00:00:00Z'),
        new Date('2026-06-30T00:00:00Z'),
        new Date('2026-07-01T00:00:00Z'),
        null,
      ),
    ).toBe(false);
  });
});
