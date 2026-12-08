import { describe, expect, it } from 'vitest';
import {
  computeEntitledUnits,
  computeLedgerAvailable,
  computeLedgerReconciliationDelta,
  computeUtilizationPct,
  detectOverlappingAbsences,
} from '../../src/modules/reports/reports.calc.js';
import { buildReportCsv, buildReportPdf } from '../../src/modules/reports/reports.export.js';

describe('Phase 7 Unit Tests: Report Calculations, Overlaps & CSV/PDF Formatters', () => {
  it('computes ledger reconciliation, entitled units, and utilization percentage accurately', () => {
    const bucket = {
      openingBalance: 2.5,
      accrued: 15,
      carryForward: 3,
      adjusted: -0.5,
      pendingReserved: 2,
      consumed: 5.5,
      expired: 1,
      encashed: 1.5,
      availableBalance: 10,
    };

    expect(computeEntitledUnits(bucket)).toBe(20);
    expect(computeLedgerAvailable(bucket)).toBe(10);
    expect(computeLedgerReconciliationDelta(bucket)).toBe(0);
    expect(computeUtilizationPct(bucket.consumed, computeEntitledUnits(bucket))).toBe(27.5);
    expect(computeUtilizationPct(0, 0)).toBe(0);

    const mismatched = { ...bucket, availableBalance: 9.5 };
    expect(computeLedgerReconciliationDelta(mismatched)).toBe(-0.5);
  });

  it('detects overlapping absences when two or more team members are off on the same day', () => {
    const overlaps = detectOverlappingAbsences(
      [
        {
          leaveId: 'l1',
          referenceNumber: 'ELMS-1',
          employeeId: 'e1',
          employeeCode: 'EMP-001',
          employeeName: 'Alice',
          leaveTypeCode: 'ANNUAL',
          leaveTypeName: 'Annual Leave',
          status: 'APPROVED',
          startDate: '2026-08-10',
          endDate: '2026-08-12',
          deductibleUnits: 3,
        },
        {
          leaveId: 'l2',
          referenceNumber: 'ELMS-2',
          employeeId: 'e2',
          employeeCode: 'EMP-002',
          employeeName: 'Bob',
          leaveTypeCode: 'SICK',
          leaveTypeName: 'Sick Leave',
          status: 'PENDING_MANAGER_APPROVAL',
          startDate: '2026-08-11',
          endDate: '2026-08-13',
          deductibleUnits: 3,
        },
        {
          leaveId: 'l3',
          referenceNumber: 'ELMS-3',
          employeeId: 'e1',
          employeeCode: 'EMP-001',
          employeeName: 'Alice',
          leaveTypeCode: 'WFH',
          leaveTypeName: 'WFH',
          status: 'APPROVED',
          startDate: '2026-08-14',
          endDate: '2026-08-14',
          deductibleUnits: 1,
        },
      ],
      '2026-08-01',
      '2026-08-31',
    );

    expect(overlaps.map((o) => o.date)).toEqual(['2026-08-11', '2026-08-12']);
    expect(overlaps[0]!.overlapCount).toBe(2);
    expect(overlaps[0]!.employees.map((e) => e.employeeCode)).toEqual(['EMP-001', 'EMP-002']);
  });

  it('escapes CSV values and neutralizes formula injection while preserving signed numbers', () => {
    const csv = buildReportCsv(
      [
        { key: 'name', label: 'Employee' },
        { key: 'adjusted', label: 'Adjusted' },
        { key: 'note', label: 'Note' },
      ],
      [
        { name: 'Jane, "Doe"', adjusted: -2.5, note: '=HYPERLINK("http://evil")' },
        { name: '+CMD', adjusted: 5, note: '@SUM(A1)' },
      ],
    );

    const lines = csv.split('\n');
    expect(lines[0]).toBe('Employee,Adjusted,Note');
    expect(lines[1]).toBe('"Jane, ""Doe""",-2.5,"\'=HYPERLINK(""http://evil"")"');
    expect(lines[2]).toBe('\'+CMD,5,\'@SUM(A1)');
  });

  it('generates valid multi-page PDF binary output starting with %PDF-', async () => {
    const manyRows = Array.from({ length: 55 }, (_, i) => ({
      employeeCode: `EMP-${String(i + 1).padStart(4, '0')}`,
      employeeName: `Employee ${i + 1}`,
      consumed: 2.5,
      availableBalance: 12.5,
    }));

    const pdf = await buildReportPdf({
      title: 'Utilization Report',
      subtitle: '2026 Annual Summary',
      organizationName: 'Acme Enterprise Corp',
      generatedBy: 'HR Admin',
      scope: 'ORGANIZATION',
      summaryItems: [
        { label: 'Headcount', value: '55' },
        { label: 'Consumed', value: '137.50 d' },
      ],
      columns: [
        { key: 'employeeCode', label: 'Emp ID', widthWeight: 1 },
        { key: 'employeeName', label: 'Employee', widthWeight: 2 },
        { key: 'consumed', label: 'Consumed', align: 'right', widthWeight: 1 },
        { key: 'availableBalance', label: 'Available', align: 'right', widthWeight: 1 },
      ],
      rows: manyRows,
    });

    expect(Buffer.isBuffer(pdf)).toBe(true);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1500);
  });
});
