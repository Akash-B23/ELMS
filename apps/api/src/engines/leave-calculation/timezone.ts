import { BusinessRuleError } from '../../utils/errors.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function parseIsoDateParts(iso: string): { year: number; month: number; day: number } {
  if (!ISO_DATE_RE.test(iso)) {
    throw new BusinessRuleError(`Invalid ISO date format '${iso}'. Expected YYYY-MM-DD`);
  }
  const parts = iso.split('-').map(Number);
  const y = parts[0] ?? 0;
  const m = parts[1] ?? 0;
  const d = parts[2] ?? 0;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new BusinessRuleError(`Calendar date '${iso}' does not exist`);
  }
  return { year: y, month: m, day: d };
}

export function isoDateToUtcDate(iso: string): Date {
  const { year, month, day } = parseIsoDateParts(iso);
  return new Date(Date.UTC(year, month - 1, day));
}

export function dateToIsoUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, days: number): string {
  const dt = isoDateToUtcDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dateToIsoUtc(dt);
}

export function diffDaysIso(laterIso: string, earlierIso: string): number {
  const laterMs = isoDateToUtcDate(laterIso).getTime();
  const earlierMs = isoDateToUtcDate(earlierIso).getTime();
  return Math.round((laterMs - earlierMs) / 86_400_000);
}

export function enumerateDatesIso(startIso: string, endIso: string): string[] {
  const diff = diffDaysIso(endIso, startIso);
  if (diff < 0) return [];
  const dates: string[] = [];
  for (let i = 0; i <= diff; i += 1) {
    dates.push(addDaysIso(startIso, i));
  }
  return dates;
}

export function getTodayIsoInTimezone(timeZone: string, now = new Date()): string {
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function getZonedParts(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));

  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  return {
    year: map.year ?? 0,
    month: map.month ?? 1,
    day: map.day ?? 1,
    hour: map.hour === 24 ? 0 : (map.hour ?? 0),
    minute: map.minute ?? 0,
    second: map.second ?? 0,
  };
}

/**
 * Converts a local (YYYY-MM-DD, HH:mm) wall clock time in an IANA timezone to UTC epoch ms.
 * Handles Spring Forward (rejects nonexistent skipped wall times) and Fall Back DST transitions.
 */
export function zonedDateTimeToUtcMs(dateIso: string, timeHm: string, timeZone: string): number {
  if (!isValidTimeZone(timeZone)) {
    throw new BusinessRuleError(`Unsupported IANA timezone '${timeZone}'`);
  }
  if (!HH_MM_RE.test(timeHm)) {
    throw new BusinessRuleError(`Invalid time format '${timeHm}'. Expected HH:mm`);
  }

  const { year, month, day } = parseIsoDateParts(dateIso);
  const hmParts = timeHm.split(':').map(Number);
  const hour = hmParts[0] ?? 0;
  const minute = hmParts[1] ?? 0;

  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guessUtc = targetWallMs;

  for (let i = 0; i < 3; i += 1) {
    const zp = getZonedParts(guessUtc, timeZone);
    const localWallMs = Date.UTC(zp.year, zp.month - 1, zp.day, zp.hour, zp.minute, zp.second);
    const diff = targetWallMs - localWallMs;
    if (diff === 0) {
      return guessUtc;
    }
    guessUtc += diff;
  }

  const finalParts = getZonedParts(guessUtc, timeZone);
  if (
    finalParts.year !== year ||
    finalParts.month !== month ||
    finalParts.day !== day ||
    finalParts.hour !== hour ||
    finalParts.minute !== minute
  ) {
    throw new BusinessRuleError(
      `Local time ${dateIso} ${timeHm} does not exist in timezone ${timeZone} due to DST transition`,
    );
  }

  return guessUtc;
}

export function timeHmToMinutes(timeHm: string): number {
  if (!HH_MM_RE.test(timeHm)) {
    throw new BusinessRuleError(`Invalid time format '${timeHm}'. Expected HH:mm`);
  }
  const hmParts = timeHm.split(':').map(Number);
  return (hmParts[0] ?? 0) * 60 + (hmParts[1] ?? 0);
}
