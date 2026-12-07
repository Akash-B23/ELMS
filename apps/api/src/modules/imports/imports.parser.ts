import type ExcelJS from 'exceljs';
import { ImportType } from '@prisma/client';
import { BusinessRuleError } from '../../utils/errors.js';

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ParsedSpreadsheetRow {
  rowNumber: number;
  raw: Record<string, string>;
}

export function normalizeHeaderKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsvText(csvText: string): {
  headers: string[];
  rows: ParsedSpreadsheetRow[];
} {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines = cleaned
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    throw new BusinessRuleError('Uploaded CSV file is empty');
  }

  const rawHeaders = splitCsvLine(lines[0]!);
  const headers = rawHeaders.map(normalizeHeaderKey);
  if (headers.length === 0 || headers.every((h) => !h)) {
    throw new BusinessRuleError('CSV header row is missing or invalid');
  }

  const rows: ParsedSpreadsheetRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]!);
    if (cells.every((c) => c === '')) continue;
    const raw: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c]!;
      if (key) {
        raw[key] = (cells[c] ?? '').trim();
      }
    }
    rows.push({ rowNumber: i + 1, raw });
  }

  return { headers, rows };
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
    if ('result' in val && val.result !== undefined) return String(val.result).trim();
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
  }
  return String(val).trim();
}

export async function parseXlsxBuffer(buffer: Buffer): Promise<{
  headers: string[];
  rows: ParsedSpreadsheetRow[];
}> {
  // Check ZIP/XLSX magic bytes PK\x03\x04
  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new BusinessRuleError('Invalid Excel (.xlsx) file signature');
  }

  const { default: ExcelJSModule } = await import('exceljs');
  const workbook = new ExcelJSModule.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 1) {
    throw new BusinessRuleError('Excel workbook contains no worksheet or rows');
  }

  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = normalizeHeaderKey(cellToString(cell.value));
  });

  if (headers.filter(Boolean).length === 0) {
    throw new BusinessRuleError('Excel header row is empty');
  }

  const rows: ParsedSpreadsheetRow[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const raw: Record<string, string> = {};
    let hasAnyValue = false;
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      const val = cellToString(row.getCell(c + 1).value);
      if (val !== '') hasAnyValue = true;
      raw[key] = val;
    }
    if (hasAnyValue) {
      rows.push({ rowNumber: r, raw });
    }
  }

  return { headers, rows };
}

export async function parseImportFile(params: {
  fileName: string;
  buffer?: Buffer;
  csvText?: string;
}): Promise<{ headers: string[]; rows: ParsedSpreadsheetRow[] }> {
  if (params.csvText !== undefined) {
    return parseCsvText(params.csvText);
  }
  if (!params.buffer) {
    throw new BusinessRuleError('Import file or CSV content is required');
  }
  if (params.buffer.length <= 0 || params.buffer.length > MAX_IMPORT_BYTES) {
    throw new BusinessRuleError('Import file size must be between 1 byte and 10 MB');
  }

  const lowerName = params.fileName.toLowerCase();
  if (lowerName.endsWith('.xlsx')) {
    return parseXlsxBuffer(params.buffer);
  }
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
    return parseCsvText(params.buffer.toString('utf8'));
  }

  // Fallback check: ZIP magic bytes => xlsx, else UTF-8 CSV
  if (params.buffer[0] === 0x50 && params.buffer[1] === 0x4b) {
    return parseXlsxBuffer(params.buffer);
  }
  return parseCsvText(params.buffer.toString('utf8'));
}

export function getImportTemplateCsv(importType: ImportType): { fileName: string; csv: string } {
  switch (importType) {
    case ImportType.EMPLOYEES:
      return {
        fileName: 'elms-employees-template.csv',
        csv: [
          'employeeId,legalName,officialEmail,joiningDate,departmentCode,designationCode,locationCode,employmentTypeCode,employmentStatus,country,timezone,reportingManagerEmployeeId,leavePolicyCode,workScheduleCode,holidayCalendarCode,phone',
          'EMP-1001,Jordan Taylor,jordan.taylor@acme.local,2026-06-01,ENG,SWE,NYC-HQ,PERMANENT,ACTIVE,United States,America/New_York,EMP-0003,STANDARD,STD-MON-FRI,US-2026,+1-555-0140',
        ].join('\n'),
      };
    case ImportType.OPENING_BALANCES:
      return {
        fileName: 'elms-opening-balances-template.csv',
        csv: [
          'employeeId,leaveTypeCode,leaveYear,amount,txType,reason',
          'EMP-0004,ANNUAL,2026,2.5,ADJUSTMENT,Mid-year carry-in grant',
        ].join('\n'),
      };
    case ImportType.HOLIDAYS:
      return {
        fileName: 'elms-holidays-template.csv',
        csv: [
          'holidayCalendarCode,year,name,date,holidayType,isHalfDay,description',
          'US-2026,2026,Founders Day,2026-08-14,COMPANY,false,Annual company celebration',
        ].join('\n'),
      };
    case ImportType.EMPLOYEE_UPDATES:
      return {
        fileName: 'elms-employee-updates-template.csv',
        csv: [
          'employeeId,effectiveDate,departmentCode,designationCode,locationCode,employmentTypeCode,reportingManagerEmployeeId,leavePolicyCode,phone,reason',
          'EMP-0004,2026-07-01,OPS,ANALYST,NYC-HQ,PERMANENT,EMP-0001,STANDARD,+1-555-0199,Department transfer',
        ].join('\n'),
      };
  }
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildImportErrorsCsv(
  errors: Array<{ rowNumber: number; field: string | null; errorMessage: string; rawRowJson: unknown }>,
): string {
  const header = ['rowNumber', 'field', 'errorMessage', 'rawData'].join(',');
  const lines = errors.map((e) =>
    [
      csvCell(e.rowNumber),
      csvCell(e.field ?? ''),
      csvCell(e.errorMessage),
      csvCell(JSON.stringify(e.rawRowJson)),
    ].join(','),
  );
  return [header, ...lines].join('\n');
}

export async function buildEmployeesXlsx(
  rows: Array<Record<string, string | number | null>>,
): Promise<Buffer> {
  const { default: ExcelJSModule } = await import('exceljs');
  const workbook = new ExcelJSModule.Workbook();
  const sheet = workbook.addWorksheet('Employees');
  const columns = [
    'employeeId',
    'legalName',
    'officialEmail',
    'joiningDate',
    'lastWorkingDate',
    'employmentStatus',
    'departmentCode',
    'designationCode',
    'locationCode',
    'employmentTypeCode',
    'country',
    'timezone',
    'leavePolicyCode',
    'reportingManagerEmployeeId',
  ];
  sheet.addRow(columns);
  sheet.getRow(1).font = { bold: true };
  for (const r of rows) {
    sheet.addRow(columns.map((c) => r[c] ?? ''));
  }
  const arrayBuf = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

export function buildEmployeesCsv(
  rows: Array<Record<string, string | number | null>>,
): string {
  const columns = [
    'employeeId',
    'legalName',
    'officialEmail',
    'joiningDate',
    'lastWorkingDate',
    'employmentStatus',
    'departmentCode',
    'designationCode',
    'locationCode',
    'employmentTypeCode',
    'country',
    'timezone',
    'leavePolicyCode',
    'reportingManagerEmployeeId',
  ];
  const header = columns.join(',');
  const lines = rows.map((r) => columns.map((c) => csvCell(r[c])).join(','));
  return [header, ...lines].join('\n');
}
