import type { LeaveYearType, RoundingMode } from '@elms/shared';
import type { ProrationInput } from './types.js';
import { addDaysIso, diffDaysIso, parseIsoDateParts, round3 } from './timezone.js';

export function applyRounding(value: number, mode: RoundingMode): number {
  const safe = Math.max(0, value);
  switch (mode) {
    case 'NONE':
      return round3(safe);
    case 'NEAREST_HALF':
      return Math.round(safe * 2) / 2;
    case 'FLOOR_HALF':
      return Math.floor(safe * 2) / 2;
    case 'CEIL_HALF':
      return Math.ceil(safe * 2) / 2;
    case 'NEAREST_QUARTER':
      return Math.round(safe * 4) / 4;
    default:
      return round3(safe);
  }
}

export function computeLeaveYearBounds(
  targetIso: string,
  leaveYearType: LeaveYearType,
  leaveYearStartMonth: number,
): { leaveYear: number; startIso: string; endIso: string } {
  const { year, month } = parseIsoDateParts(targetIso);
  const startMonth = leaveYearType === 'CALENDAR' ? 1 : Math.min(12, Math.max(1, leaveYearStartMonth));

  if (startMonth === 1) {
    return {
      leaveYear: year,
      startIso: `${year}-01-01`,
      endIso: `${year}-12-31`,
    };
  }

  const leaveYear = month >= startMonth ? year : year - 1;
  const startIso = `${leaveYear}-${String(startMonth).padStart(2, '0')}-01`;
  const nextStartIso = `${leaveYear + 1}-${String(startMonth).padStart(2, '0')}-01`;
  const endIso = addDaysIso(nextStartIso, -1);

  return { leaveYear, startIso, endIso };
}

export function calculateProratedEntitlement(input: ProrationInput): number {
  const {
    annualEntitlement,
    leaveYearStartIso,
    leaveYearEndIso,
    joiningDateIso,
    prorationMethod,
    joiningCutoffDay,
    roundingMode,
  } = input;

  if (annualEntitlement <= 0) return 0;

  // Joined on or before the start of the leave year -> full entitlement
  if (joiningDateIso <= leaveYearStartIso || prorationMethod === 'NONE') {
    return applyRounding(annualEntitlement, roundingMode);
  }

  // Joined after the leave year ended -> 0
  if (joiningDateIso > leaveYearEndIso) {
    return 0;
  }

  if (prorationMethod === 'DAILY_PRO_RATA') {
    const totalDays = diffDaysIso(leaveYearEndIso, leaveYearStartIso) + 1;
    const remainingDays = diffDaysIso(leaveYearEndIso, joiningDateIso) + 1;
    const raw = (annualEntitlement * remainingDays) / totalDays;
    return applyRounding(raw, roundingMode);
  }

  if (prorationMethod === 'MONTHLY_CUTOFF') {
    const startParts = parseIsoDateParts(leaveYearStartIso);
    const endParts = parseIsoDateParts(leaveYearEndIso);
    const joinParts = parseIsoDateParts(joiningDateIso);

    const totalMonths =
      (endParts.year - startParts.year) * 12 + (endParts.month - startParts.month) + 1;
    let remainingMonths =
      (endParts.year - joinParts.year) * 12 + (endParts.month - joinParts.month) + 1;

    const cutoff = joiningCutoffDay ?? 15;
    if (joinParts.day > cutoff) {
      remainingMonths = Math.max(0, remainingMonths - 1);
    }

    const raw = (annualEntitlement * remainingMonths) / Math.max(1, totalMonths);
    return applyRounding(raw, roundingMode);
  }

  return applyRounding(annualEntitlement, roundingMode);
}

export interface EntitlementOverrideRow {
  employmentTypeId: string | null;
  tenureMinMonths: number | null;
  tenureMaxMonths: number | null;
  entitlementDays: number;
}

export function resolveEffectiveEntitlement(
  baseEntitlement: number,
  overrides: EntitlementOverrideRow[],
  employmentTypeId: string,
  joiningDateIso: string,
  asOfIso: string,
): number {
  if (!overrides.length) return baseEntitlement;

  const join = parseIsoDateParts(joiningDateIso);
  const asOf = parseIsoDateParts(asOfIso);
  const tenureMonths = Math.max(
    0,
    (asOf.year - join.year) * 12 + (asOf.month - join.month) - (asOf.day < join.day ? 1 : 0),
  );

  const matching = overrides.filter((o) => {
    if (o.employmentTypeId && o.employmentTypeId !== employmentTypeId) return false;
    if (o.tenureMinMonths !== null && tenureMonths < o.tenureMinMonths) return false;
    if (o.tenureMaxMonths !== null && tenureMonths > o.tenureMaxMonths) return false;
    return true;
  });

  if (!matching.length) return baseEntitlement;

  // Prefer most specific rule (employmentType match + highest tenureMinMonths)
  matching.sort((a, b) => {
    const aSpec = (a.employmentTypeId ? 2 : 0) + (a.tenureMinMonths !== null ? 1 : 0);
    const bSpec = (b.employmentTypeId ? 2 : 0) + (b.tenureMinMonths !== null ? 1 : 0);
    if (bSpec !== aSpec) return bSpec - aSpec;
    return (b.tenureMinMonths ?? -1) - (a.tenureMinMonths ?? -1);
  });

  return matching[0]?.entitlementDays ?? baseEntitlement;
}
