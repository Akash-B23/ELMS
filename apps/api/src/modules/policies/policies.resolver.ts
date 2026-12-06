export interface PolicyVersionWindow {
  id: string;
  versionNumber: number;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  effectiveFrom: Date;
  effectiveTo: Date | null;
}

function toDayStartUtc(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Resolves the applicable ACTIVE (or ARCHIVED historical) policy version for a given target date.
 * Prefers the highest versionNumber whose [effectiveFrom, effectiveTo] window covers the date.
 */
export function resolveEffectivePolicyVersion<T extends PolicyVersionWindow>(
  versions: T[],
  targetDate: Date,
  includeArchived = true,
): T | null {
  const targetMs = toDayStartUtc(targetDate);
  const candidates = versions
    .filter((v) => v.status === 'ACTIVE' || (includeArchived && v.status === 'ARCHIVED'))
    .filter((v) => {
      const startMs = toDayStartUtc(v.effectiveFrom);
      const endMs = v.effectiveTo ? toDayStartUtc(v.effectiveTo) : Number.POSITIVE_INFINITY;
      return targetMs >= startMs && targetMs <= endMs;
    })
    .sort((a, b) => b.versionNumber - a.versionNumber);

  return candidates[0] ?? null;
}

/**
 * Checks whether two inclusive [effectiveFrom, effectiveTo] intervals overlap.
 */
export function doDateRangesOverlap(
  aStart: Date,
  aEnd: Date | null,
  bStart: Date,
  bEnd: Date | null,
): boolean {
  const s1 = toDayStartUtc(aStart);
  const e1 = aEnd ? toDayStartUtc(aEnd) : Number.POSITIVE_INFINITY;
  const s2 = toDayStartUtc(bStart);
  const e2 = bEnd ? toDayStartUtc(bEnd) : Number.POSITIVE_INFINITY;
  return s1 <= e2 && s2 <= e1;
}
