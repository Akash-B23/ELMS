import { HOLIDAY_TYPES, type HolidayType } from '@elms/shared';

export interface ParsedHolidayRow {
  rowNumber: number;
  name: string;
  date: string;
  holidayType: HolidayType;
  isHalfDay: boolean;
  description: string | null;
}

export interface HolidayImportError {
  rowNumber: number;
  field: string;
  message: string;
  raw: string;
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

export function parseHolidayCsv(csvText: string): {
  validRows: ParsedHolidayRow[];
  errors: HolidayImportError[];
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { validRows: [], errors: [{ rowNumber: 1, field: 'file', message: 'CSV content is empty', raw: '' }] };
  }

  const headerCells = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const nameIdx = headerCells.indexOf('name');
  const dateIdx = headerCells.indexOf('date');
  const typeIdx = headerCells.indexOf('type') !== -1 ? headerCells.indexOf('type') : headerCells.indexOf('holidaytype');
  const halfIdx = headerCells.indexOf('ishalfday') !== -1 ? headerCells.indexOf('ishalfday') : headerCells.indexOf('halfday');
  const descIdx = headerCells.indexOf('description');

  if (nameIdx === -1 || dateIdx === -1) {
    return {
      validRows: [],
      errors: [
        {
          rowNumber: 1,
          field: 'header',
          message: 'CSV header must contain at least "name" and "date" columns',
          raw: lines[0]!,
        },
      ],
    };
  }

  const validRows: ParsedHolidayRow[] = [];
  const errors: HolidayImportError[] = [];
  const seenKeys = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i]!;
    const rowNumber = i + 1;
    const cells = splitCsvLine(raw);

    const name = (cells[nameIdx] ?? '').trim();
    const dateStr = (cells[dateIdx] ?? '').trim();
    const typeRaw = ((typeIdx !== -1 ? cells[typeIdx] : 'PUBLIC') || 'PUBLIC').toUpperCase();
    const halfRaw = ((halfIdx !== -1 ? cells[halfIdx] : 'false') || 'false').toLowerCase();
    const description = descIdx !== -1 && cells[descIdx] ? cells[descIdx]!.trim() : null;

    if (!name) {
      errors.push({ rowNumber, field: 'name', message: 'Holiday name is required', raw });
      continue;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || Number.isNaN(Date.parse(`${dateStr}T00:00:00Z`))) {
      errors.push({ rowNumber, field: 'date', message: 'Date must be YYYY-MM-DD', raw });
      continue;
    }

    if (!HOLIDAY_TYPES.includes(typeRaw as HolidayType)) {
      errors.push({
        rowNumber,
        field: 'holidayType',
        message: `Invalid holiday type '${typeRaw}'. Allowed: ${HOLIDAY_TYPES.join(', ')}`,
        raw,
      });
      continue;
    }

    const dedupeKey = `${dateStr}::${name.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) {
      errors.push({ rowNumber, field: 'date', message: 'Duplicate holiday name and date in CSV', raw });
      continue;
    }
    seenKeys.add(dedupeKey);

    validRows.push({
      rowNumber,
      name,
      date: dateStr,
      holidayType: typeRaw as HolidayType,
      isHalfDay: halfRaw === 'true' || halfRaw === '1' || halfRaw === 'yes',
      description,
    });
  }

  return { validRows, errors };
}
