import { parseIsoDateParts } from '../leave-calculation/index.js';

export interface CarryForwardCalculationInput {
  availableBalance: number;
  enabled: boolean;
  maxCarryForwardDays: number;
}

/**
 * Pure calculation for year-end carry-forward and lapsed expiry amounts.
 */
export function computeYearEndCarryForwardAmounts(input: CarryForwardCalculationInput): {
  carryForwardAmount: number;
  expiredAmount: number;
} {
  const remaining = Math.max(0, Math.round(input.availableBalance * 1000) / 1000);
  if (remaining <= 0) {
    return { carryForwardAmount: 0, expiredAmount: 0 };
  }
  if (!input.enabled) {
    return { carryForwardAmount: 0, expiredAmount: remaining };
  }
  const cap = Math.max(0, Math.round(input.maxCarryForwardDays * 1000) / 1000);
  const carryForwardAmount = Math.min(remaining, cap);
  const expiredAmount = Math.max(0, Math.round((remaining - carryForwardAmount) * 1000) / 1000);
  return { carryForwardAmount, expiredAmount };
}

export function computeCarryForwardExpiryDateIso(
  leaveYearStartIso: string,
  expiryMonths: number | null | undefined,
): string | null {
  if (!expiryMonths || expiryMonths <= 0) return null;
  const start = parseIsoDateParts(leaveYearStartIso);
  const d = new Date(Date.UTC(start.year, start.month - 1 + expiryMonths, start.day));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Pure calculation for mid-year carry-forward expiry based on consumption priority.
 */
export function computeUnusedCarryForwardToExpire(params: {
  carryForward: number;
  openingBalance: number;
  accrued: number;
  adjusted: number;
  consumed: number;
  encashed: number;
  alreadyExpired: number;
  availableBalance: number;
  consumptionPriority: 'CARRY_FORWARD_FIRST' | 'CURRENT_FIRST';
}): number {
  const cf = Math.max(0, params.carryForward);
  if (cf <= 0) return 0;

  const usedPool = Math.max(0, params.consumed + params.encashed);
  let unusedCf = 0;

  if (params.consumptionPriority === 'CARRY_FORWARD_FIRST') {
    unusedCf = Math.max(0, cf - usedPool - params.alreadyExpired);
  } else {
    const currentPool = Math.max(0, params.openingBalance + params.accrued + params.adjusted);
    const overflowUsedFromCf = Math.max(0, usedPool - currentPool);
    unusedCf = Math.max(0, cf - overflowUsedFromCf - params.alreadyExpired);
  }

  const maxExpirable = Math.max(0, params.availableBalance);
  return Math.min(Math.round(unusedCf * 1000) / 1000, Math.round(maxExpirable * 1000) / 1000);
}
