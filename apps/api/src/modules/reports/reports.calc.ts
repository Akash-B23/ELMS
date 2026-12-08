export function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export interface LedgerBucket {
  openingBalance: number;
  accrued: number;
  carryForward: number;
  adjusted: number;
  pendingReserved: number;
  consumed: number;
  expired: number;
  encashed: number;
  availableBalance: number;
}

export function computeEntitledUnits(b: Pick<LedgerBucket, 'openingBalance' | 'accrued' | 'carryForward' | 'adjusted'>): number {
  return round3(b.openingBalance + b.accrued + b.carryForward + b.adjusted);
}

export function computeLedgerAvailable(b: Omit<LedgerBucket, 'availableBalance'>): number {
  return round3(
    b.openingBalance +
      b.accrued +
      b.carryForward +
      b.adjusted -
      b.pendingReserved -
      b.consumed -
      b.expired -
      b.encashed,
  );
}

export function computeLedgerReconciliationDelta(b: LedgerBucket): number {
  return round3(b.availableBalance - computeLedgerAvailable(b));
}

export function computeUtilizationPct(consumed: number, entitled: number): number {
  if (entitled <= 0) return 0;
  return round2((consumed / entitled) * 100);
}

export interface ScopedAbsenceEntry {
  leaveId: string;
  referenceNumber: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  status: string;
  startDate: string;
  endDate: string;
  deductibleUnits: number;
}

export interface OverlapDateSummary {
  date: string;
  overlapCount: number;
  employees: Array<{
    employeeId: string;
    employeeCode: string;
    employeeName: string;
    leaveTypeCode: string;
    referenceNumber: string;
    status: string;
  }>;
}

export function detectOverlappingAbsences(
  absences: ScopedAbsenceEntry[],
  windowStartIso: string,
  windowEndIso: string,
): OverlapDateSummary[] {
  const byDate = new Map<
    string,
    Map<
      string,
      {
        employeeId: string;
        employeeCode: string;
        employeeName: string;
        leaveTypeCode: string;
        referenceNumber: string;
        status: string;
      }
    >
  >();

  const startMs = Date.parse(`${windowStartIso}T00:00:00Z`);
  const endMs = Date.parse(`${windowEndIso}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return [];

  for (const item of absences) {
    const itemStart = Math.max(startMs, Date.parse(`${item.startDate}T00:00:00Z`));
    const itemEnd = Math.min(endMs, Date.parse(`${item.endDate}T00:00:00Z`));
    if (Number.isNaN(itemStart) || Number.isNaN(itemEnd) || itemEnd < itemStart) continue;

    for (let t = itemStart; t <= itemEnd; t += 86_400_000) {
      const iso = new Date(t).toISOString().slice(0, 10);
      let empMap = byDate.get(iso);
      if (!empMap) {
        empMap = new Map();
        byDate.set(iso, empMap);
      }
      if (!empMap.has(item.employeeId)) {
        empMap.set(item.employeeId, {
          employeeId: item.employeeId,
          employeeCode: item.employeeCode,
          employeeName: item.employeeName,
          leaveTypeCode: item.leaveTypeCode,
          referenceNumber: item.referenceNumber,
          status: item.status,
        });
      }
    }
  }

  const overlaps: OverlapDateSummary[] = [];
  for (const [date, empMap] of Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (empMap.size >= 2) {
      overlaps.push({
        date,
        overlapCount: empMap.size,
        employees: Array.from(empMap.values()),
      });
    }
  }
  return overlaps;
}
