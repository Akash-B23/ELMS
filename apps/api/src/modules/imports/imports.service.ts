import {
  AccountStatus,
  EmploymentStatus,
  HolidayType,
  ImportJobStatus,
  ImportType,
  LeaveAdjustmentType,
  LedgerTxType,
  Prisma,
  RelationshipType,
  TokenPurpose,
} from '@prisma/client';
import {
  EMPLOYMENT_STATUSES,
  ERROR_CODES,
  HOLIDAY_TYPES,
  SYSTEM_ROLES,
  type EmploymentStatus as SharedEmploymentStatus,
  type HolidayType as SharedHolidayType,
} from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { generateRandomToken, sha256 } from '../../utils/crypto.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  initializeProratedBalancesForEmployee,
  postLedgerTransaction,
} from '../../engines/balance-ledger/index.js';
import { dateToIsoUtc } from '../../engines/leave-calculation/index.js';
import {
  buildEmployeesCsv,
  buildEmployeesXlsx,
  buildImportErrorsCsv,
  parseImportFile,
} from './imports.parser.js';
import type { listImportJobsQuerySchema } from './imports.schema.js';

interface ImportErrorRecord {
  rowNumber: number;
  field: string | null;
  errorMessage: string;
  rawRowJson: Record<string, string>;
}

interface ValidEmployeeImportRow {
  rowNumber: number;
  employeeId: string;
  legalName: string;
  officialEmail: string;
  joiningDate: string;
  departmentId: string;
  designationId: string;
  locationId: string;
  employmentTypeId: string;
  employmentStatus: EmploymentStatus;
  country: string;
  timezone: string;
  reportingManagerEmployeeId: string | null;
  leavePolicyId: string | null;
  workScheduleId: string | null;
  holidayCalendarId: string | null;
  phone: string | null;
}

interface ValidOpeningBalanceRow {
  rowNumber: number;
  employeeProfileId: string;
  employeeId: string;
  leaveTypeId: string;
  leaveTypeCode: string;
  leaveYear: number;
  amount: number;
  txType: 'OPENING' | 'ADJUSTMENT';
  reason: string;
}

interface ValidHolidayRow {
  rowNumber: number;
  holidayCalendarId: string;
  holidayCalendarCode: string;
  name: string;
  date: string;
  holidayType: HolidayType;
  isHalfDay: boolean;
  description: string | null;
}

interface ValidEmployeeUpdateRow {
  rowNumber: number;
  employeeProfileId: string;
  employeeId: string;
  effectiveDate: string;
  departmentId?: string;
  designationId?: string;
  locationId?: string;
  employmentTypeId?: string;
  reportingManagerId?: string | null;
  leavePolicyId?: string | null;
  phone?: string | null;
  reason: string;
}

function isIsoDate(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val) && !Number.isNaN(Date.parse(`${val}T00:00:00Z`));
}

function isEmail(val: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
}

export async function previewImportJob(
  auth: AuthContext,
  params: {
    importType: ImportType;
    fileName: string;
    buffer?: Buffer;
    csvText?: string;
  },
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;
  const parsed = await parseImportFile({
    fileName: params.fileName,
    buffer: params.buffer,
    csvText: params.csvText,
  });

  if (parsed.rows.length === 0) {
    throw new BusinessRuleError('Uploaded file contains header only and zero data rows');
  }

  const errors: ImportErrorRecord[] = [];
  let duplicateRows = 0;
  let validRows: Array<
    ValidEmployeeImportRow | ValidOpeningBalanceRow | ValidHolidayRow | ValidEmployeeUpdateRow
  > = [];

  if (params.importType === ImportType.EMPLOYEES) {
    const [
      departments,
      designations,
      locations,
      employmentTypes,
      policies,
      workingCals,
      holidayCals,
      existingEmployees,
      existingUsers,
      org,
    ] = await Promise.all([
      prisma.department.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.designation.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.location.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.employmentType.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.leavePolicy.findMany({ where: { organizationId, isActive: true, deletedAt: null } }),
      prisma.workingCalendar.findMany({ where: { organizationId, isActive: true, deletedAt: null } }),
      prisma.holidayCalendar.findMany({ where: { organizationId, isActive: true, deletedAt: null } }),
      prisma.employeeProfile.findMany({ where: { organizationId }, select: { employeeId: true, officialEmail: true } }),
      prisma.user.findMany({ where: { organizationId }, select: { officialEmail: true } }),
      prisma.organization.findUnique({ where: { id: organizationId }, select: { defaultTimezone: true } }),
    ]);

    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d]));
    const desigByCode = new Map(designations.map((d) => [d.code.toUpperCase(), d]));
    const locByCode = new Map(locations.map((l) => [l.code.toUpperCase(), l]));
    const empTypeByCode = new Map(employmentTypes.map((e) => [e.code.toUpperCase(), e]));
    const policyByCode = new Map(policies.map((p) => [p.code.toUpperCase(), p]));
    const wcByCode = new Map(workingCals.map((w) => [w.code.toUpperCase(), w]));
    const hcByCode = new Map(holidayCals.map((h) => [h.code.toUpperCase(), h]));

    const defaultWc = workingCals.find((w) => w.isDefault) ?? null;
    const defaultHc = holidayCals.find((h) => h.isDefault) ?? null;

    const dbEmpIds = new Set(existingEmployees.map((e) => e.employeeId.toUpperCase()));
    const dbEmails = new Set([
      ...existingEmployees.map((e) => e.officialEmail.toLowerCase()),
      ...existingUsers.map((u) => u.officialEmail.toLowerCase()),
    ]);

    const seenEmpIds = new Set<string>();
    const seenEmails = new Set<string>();
    const employeeRows: ValidEmployeeImportRow[] = [];

    for (const row of parsed.rows) {
      const r = row.raw;
      const empId = (r.employeeid || r.empid || '').trim();
      const legalName = (r.legalname || r.fullname || r.name || '').trim();
      const email = (r.officialemail || r.email || '').trim().toLowerCase();
      const joiningDate = (r.joiningdate || '').trim();
      const deptCode = (r.departmentcode || r.department || '').trim().toUpperCase();
      const desigCode = (r.designationcode || r.designation || '').trim().toUpperCase();
      const locCode = (r.locationcode || r.location || '').trim().toUpperCase();
      const empTypeCode = (r.employmenttypecode || r.employmenttype || 'PERMANENT').trim().toUpperCase();
      const statusRaw = (r.employmentstatus || 'ACTIVE').trim().toUpperCase();
      const country = (r.country || '').trim();
      const timezone = (r.timezone || '').trim();
      const mgrEmpId = (r.reportingmanageremployeeid || r.managercode || r.managerid || '').trim();
      const policyCode = (r.leavepolicycode || r.policycode || '').trim().toUpperCase();
      const wcCode = (r.workschedulecode || r.workingcalendarcode || '').trim().toUpperCase();
      const hcCode = (r.holidaycalendarcode || '').trim().toUpperCase();
      const phone = (r.phone || '').trim() || null;

      if (!empId) {
        errors.push({ rowNumber: row.rowNumber, field: 'employeeId', errorMessage: 'employeeId is required', rawRowJson: r });
        continue;
      }
      if (!legalName) {
        errors.push({ rowNumber: row.rowNumber, field: 'legalName', errorMessage: 'legalName is required', rawRowJson: r });
        continue;
      }
      if (!email || !isEmail(email)) {
        errors.push({ rowNumber: row.rowNumber, field: 'officialEmail', errorMessage: 'Valid officialEmail is required', rawRowJson: r });
        continue;
      }
      if (!isIsoDate(joiningDate)) {
        errors.push({ rowNumber: row.rowNumber, field: 'joiningDate', errorMessage: 'joiningDate must be YYYY-MM-DD', rawRowJson: r });
        continue;
      }

      // Duplicate checks (in-file & DB)
      if (seenEmpIds.has(empId.toUpperCase()) || dbEmpIds.has(empId.toUpperCase())) {
        duplicateRows += 1;
        errors.push({
          rowNumber: row.rowNumber,
          field: 'employeeId',
          errorMessage: seenEmpIds.has(empId.toUpperCase())
            ? `Duplicate employeeId '${empId}' inside file`
            : `Employee ID '${empId}' already exists in organization`,
          rawRowJson: r,
        });
        continue;
      }
      if (seenEmails.has(email) || dbEmails.has(email)) {
        duplicateRows += 1;
        errors.push({
          rowNumber: row.rowNumber,
          field: 'officialEmail',
          errorMessage: seenEmails.has(email)
            ? `Duplicate officialEmail '${email}' inside file`
            : `Official email '${email}' already exists in organization`,
          rawRowJson: r,
        });
        continue;
      }

      const dept = deptByCode.get(deptCode);
      if (!dept) {
        errors.push({ rowNumber: row.rowNumber, field: 'departmentCode', errorMessage: `Unknown departmentCode '${deptCode}'`, rawRowJson: r });
        continue;
      }
      const desig = desigByCode.get(desigCode);
      if (!desig) {
        errors.push({ rowNumber: row.rowNumber, field: 'designationCode', errorMessage: `Unknown designationCode '${desigCode}'`, rawRowJson: r });
        continue;
      }
      const loc = locByCode.get(locCode);
      if (!loc) {
        errors.push({ rowNumber: row.rowNumber, field: 'locationCode', errorMessage: `Unknown locationCode '${locCode}'`, rawRowJson: r });
        continue;
      }
      const empType = empTypeByCode.get(empTypeCode);
      if (!empType) {
        errors.push({ rowNumber: row.rowNumber, field: 'employmentTypeCode', errorMessage: `Unknown employmentTypeCode '${empTypeCode}'`, rawRowJson: r });
        continue;
      }
      if (!EMPLOYMENT_STATUSES.includes(statusRaw as SharedEmploymentStatus)) {
        errors.push({ rowNumber: row.rowNumber, field: 'employmentStatus', errorMessage: `Invalid employmentStatus '${statusRaw}'`, rawRowJson: r });
        continue;
      }

      let policyId: string | null = null;
      if (policyCode) {
        const pol = policyByCode.get(policyCode);
        if (!pol) {
          errors.push({ rowNumber: row.rowNumber, field: 'leavePolicyCode', errorMessage: `Unknown leavePolicyCode '${policyCode}'`, rawRowJson: r });
          continue;
        }
        policyId = pol.id;
      }

      let wcId: string | null = defaultWc?.id ?? null;
      if (wcCode) {
        const wc = wcByCode.get(wcCode);
        if (!wc) {
          errors.push({ rowNumber: row.rowNumber, field: 'workScheduleCode', errorMessage: `Unknown workScheduleCode '${wcCode}'`, rawRowJson: r });
          continue;
        }
        wcId = wc.id;
      }

      let hcId: string | null = defaultHc?.id ?? null;
      if (hcCode) {
        const hc = hcByCode.get(hcCode);
        if (!hc) {
          errors.push({ rowNumber: row.rowNumber, field: 'holidayCalendarCode', errorMessage: `Unknown holidayCalendarCode '${hcCode}'`, rawRowJson: r });
          continue;
        }
        hcId = hc.id;
      }

      if (mgrEmpId && !dbEmpIds.has(mgrEmpId.toUpperCase()) && !seenEmpIds.has(mgrEmpId.toUpperCase())) {
        errors.push({
          rowNumber: row.rowNumber,
          field: 'reportingManagerEmployeeId',
          errorMessage: `Reporting manager '${mgrEmpId}' not found in organization or prior rows`,
          rawRowJson: r,
        });
        continue;
      }

      seenEmpIds.add(empId.toUpperCase());
      seenEmails.add(email);

      employeeRows.push({
        rowNumber: row.rowNumber,
        employeeId: empId,
        legalName,
        officialEmail: email,
        joiningDate,
        departmentId: dept.id,
        designationId: desig.id,
        locationId: loc.id,
        employmentTypeId: empType.id,
        employmentStatus: statusRaw as EmploymentStatus,
        country: country || loc.country,
        timezone: timezone || loc.timezone || org?.defaultTimezone || 'UTC',
        reportingManagerEmployeeId: mgrEmpId || null,
        leavePolicyId: policyId,
        workScheduleId: wcId,
        holidayCalendarId: hcId,
        phone,
      });
    }
    validRows = employeeRows;
  } else if (params.importType === ImportType.OPENING_BALANCES) {
    const [employees, leaveTypes] = await Promise.all([
      prisma.employeeProfile.findMany({
        where: { organizationId, deletedAt: null },
        select: { id: true, employeeId: true },
      }),
      prisma.leaveType.findMany({
        where: { organizationId, deletedAt: null },
        select: { id: true, code: true },
      }),
    ]);

    const empByCode = new Map(employees.map((e) => [e.employeeId.toUpperCase(), e]));
    const ltByCode = new Map(leaveTypes.map((l) => [l.code.toUpperCase(), l]));
    const seenKeys = new Set<string>();
    const balanceRows: ValidOpeningBalanceRow[] = [];

    for (const row of parsed.rows) {
      const r = row.raw;
      const empCode = (r.employeeid || r.empid || '').trim();
      const ltCode = (r.leavetypecode || r.leavetype || '').trim().toUpperCase();
      const yearNum = Number(r.leaveyear || r.year || '');
      const amountNum = Number(r.amount || r.days || '');
      const txTypeRaw = (r.txtype || 'OPENING').trim().toUpperCase();
      const reason = (r.reason || 'Bulk import balance grant').trim();

      const emp = empByCode.get(empCode.toUpperCase());
      if (!emp) {
        errors.push({ rowNumber: row.rowNumber, field: 'employeeId', errorMessage: `Unknown employeeId '${empCode}'`, rawRowJson: r });
        continue;
      }
      const lt = ltByCode.get(ltCode);
      if (!lt) {
        errors.push({ rowNumber: row.rowNumber, field: 'leaveTypeCode', errorMessage: `Unknown leaveTypeCode '${ltCode}'`, rawRowJson: r });
        continue;
      }
      if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
        errors.push({ rowNumber: row.rowNumber, field: 'leaveYear', errorMessage: 'Invalid leaveYear', rawRowJson: r });
        continue;
      }
      if (!Number.isFinite(amountNum)) {
        errors.push({ rowNumber: row.rowNumber, field: 'amount', errorMessage: 'Numeric amount is required', rawRowJson: r });
        continue;
      }
      if (txTypeRaw !== 'OPENING' && txTypeRaw !== 'ADJUSTMENT') {
        errors.push({ rowNumber: row.rowNumber, field: 'txType', errorMessage: 'txType must be OPENING or ADJUSTMENT', rawRowJson: r });
        continue;
      }
      if (txTypeRaw === 'OPENING' && amountNum < 0) {
        errors.push({ rowNumber: row.rowNumber, field: 'amount', errorMessage: 'OPENING balance must be non-negative', rawRowJson: r });
        continue;
      }
      if (txTypeRaw === 'ADJUSTMENT' && amountNum === 0) {
        errors.push({ rowNumber: row.rowNumber, field: 'amount', errorMessage: 'ADJUSTMENT amount must be non-zero', rawRowJson: r });
        continue;
      }

      const dedupeKey = `${emp.id}::${lt.id}::${yearNum}::${txTypeRaw}`;
      if (seenKeys.has(dedupeKey)) {
        duplicateRows += 1;
        errors.push({ rowNumber: row.rowNumber, field: 'employeeId', errorMessage: 'Duplicate employee/leaveType/year row in file', rawRowJson: r });
        continue;
      }
      seenKeys.add(dedupeKey);

      balanceRows.push({
        rowNumber: row.rowNumber,
        employeeProfileId: emp.id,
        employeeId: emp.employeeId,
        leaveTypeId: lt.id,
        leaveTypeCode: lt.code,
        leaveYear: yearNum,
        amount: Math.round(amountNum * 1000) / 1000,
        txType: txTypeRaw,
        reason,
      });
    }
    validRows = balanceRows;
  } else if (params.importType === ImportType.HOLIDAYS) {
    const calendars = await prisma.holidayCalendar.findMany({
      where: { organizationId, deletedAt: null },
      include: { holidays: { select: { date: true, name: true } } },
    });
    const calMap = new Map(calendars.map((c) => [`${c.code.toUpperCase()}::${c.year}`, c]));
    const seenKeys = new Set<string>();
    const holidayRows: ValidHolidayRow[] = [];

    for (const row of parsed.rows) {
      const r = row.raw;
      const calCode = (r.holidaycalendarcode || r.calendarcode || '').trim().toUpperCase();
      const dateStr = (r.date || '').trim();
      const yearNum = Number(r.year || dateStr.slice(0, 4));
      const name = (r.name || '').trim();
      const typeRaw = (r.holidaytype || r.type || 'PUBLIC').trim().toUpperCase();
      const isHalfRaw = (r.ishalfday || r.halfday || 'false').trim().toLowerCase();
      const description = (r.description || '').trim() || null;

      if (!name) {
        errors.push({ rowNumber: row.rowNumber, field: 'name', errorMessage: 'Holiday name is required', rawRowJson: r });
        continue;
      }
      if (!isIsoDate(dateStr)) {
        errors.push({ rowNumber: row.rowNumber, field: 'date', errorMessage: 'date must be YYYY-MM-DD', rawRowJson: r });
        continue;
      }
      const cal = calMap.get(`${calCode}::${yearNum}`);
      if (!cal) {
        errors.push({ rowNumber: row.rowNumber, field: 'holidayCalendarCode', errorMessage: `Unknown holiday calendar '${calCode}' for year ${yearNum}`, rawRowJson: r });
        continue;
      }
      if (!HOLIDAY_TYPES.includes(typeRaw as SharedHolidayType)) {
        errors.push({ rowNumber: row.rowNumber, field: 'holidayType', errorMessage: `Invalid holidayType '${typeRaw}'`, rawRowJson: r });
        continue;
      }

      const dbDup = cal.holidays.some(
        (h) => dateToIsoUtc(h.date) === dateStr && h.name.toLowerCase() === name.toLowerCase(),
      );
      const fileKey = `${cal.id}::${dateStr}::${name.toLowerCase()}`;
      if (dbDup || seenKeys.has(fileKey)) {
        duplicateRows += 1;
        errors.push({
          rowNumber: row.rowNumber,
          field: 'date',
          errorMessage: dbDup ? 'Holiday already exists in calendar' : 'Duplicate holiday row in file',
          rawRowJson: r,
        });
        continue;
      }
      seenKeys.add(fileKey);

      holidayRows.push({
        rowNumber: row.rowNumber,
        holidayCalendarId: cal.id,
        holidayCalendarCode: cal.code,
        name,
        date: dateStr,
        holidayType: typeRaw as HolidayType,
        isHalfDay: isHalfRaw === 'true' || isHalfRaw === '1' || isHalfRaw === 'yes',
        description,
      });
    }
    validRows = holidayRows;
  } else if (params.importType === ImportType.EMPLOYEE_UPDATES) {
    const [employees, departments, designations, locations, employmentTypes, policies] = await Promise.all([
      prisma.employeeProfile.findMany({ where: { organizationId, deletedAt: null }, select: { id: true, employeeId: true } }),
      prisma.department.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.designation.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.location.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.employmentType.findMany({ where: { organizationId, deletedAt: null } }),
      prisma.leavePolicy.findMany({ where: { organizationId, isActive: true, deletedAt: null } }),
    ]);
    const empByCode = new Map(employees.map((e) => [e.employeeId.toUpperCase(), e]));
    const deptByCode = new Map(departments.map((d) => [d.code.toUpperCase(), d]));
    const desigByCode = new Map(designations.map((d) => [d.code.toUpperCase(), d]));
    const locByCode = new Map(locations.map((l) => [l.code.toUpperCase(), l]));
    const empTypeByCode = new Map(employmentTypes.map((e) => [e.code.toUpperCase(), e]));
    const policyByCode = new Map(policies.map((p) => [p.code.toUpperCase(), p]));

    const seenEmp = new Set<string>();
    const updateRows: ValidEmployeeUpdateRow[] = [];

    for (const row of parsed.rows) {
      const r = row.raw;
      const empCode = (r.employeeid || r.empid || '').trim();
      const effectiveDate = (r.effectivedate || new Date().toISOString().slice(0, 10)).trim();
      const deptCode = (r.departmentcode || '').trim().toUpperCase();
      const desigCode = (r.designationcode || '').trim().toUpperCase();
      const locCode = (r.locationcode || '').trim().toUpperCase();
      const empTypeCode = (r.employmenttypecode || '').trim().toUpperCase();
      const mgrCode = (r.reportingmanageremployeeid || '').trim().toUpperCase();
      const policyCode = (r.leavepolicycode || '').trim().toUpperCase();
      const phone = (r.phone || '').trim();
      const reason = (r.reason || 'Bulk employee update').trim();

      const emp = empByCode.get(empCode.toUpperCase());
      if (!emp) {
        errors.push({ rowNumber: row.rowNumber, field: 'employeeId', errorMessage: `Unknown employeeId '${empCode}'`, rawRowJson: r });
        continue;
      }
      if (!isIsoDate(effectiveDate)) {
        errors.push({ rowNumber: row.rowNumber, field: 'effectiveDate', errorMessage: 'effectiveDate must be YYYY-MM-DD', rawRowJson: r });
        continue;
      }
      if (seenEmp.has(emp.id)) {
        duplicateRows += 1;
        errors.push({ rowNumber: row.rowNumber, field: 'employeeId', errorMessage: `Duplicate update row for '${empCode}' in file`, rawRowJson: r });
        continue;
      }

      const out: ValidEmployeeUpdateRow = {
        rowNumber: row.rowNumber,
        employeeProfileId: emp.id,
        employeeId: emp.employeeId,
        effectiveDate,
        reason,
      };
      if (deptCode) {
        const d = deptByCode.get(deptCode);
        if (!d) {
          errors.push({ rowNumber: row.rowNumber, field: 'departmentCode', errorMessage: `Unknown departmentCode '${deptCode}'`, rawRowJson: r });
          continue;
        }
        out.departmentId = d.id;
      }
      if (desigCode) {
        const d = desigByCode.get(desigCode);
        if (!d) {
          errors.push({ rowNumber: row.rowNumber, field: 'designationCode', errorMessage: `Unknown designationCode '${desigCode}'`, rawRowJson: r });
          continue;
        }
        out.designationId = d.id;
      }
      if (locCode) {
        const l = locByCode.get(locCode);
        if (!l) {
          errors.push({ rowNumber: row.rowNumber, field: 'locationCode', errorMessage: `Unknown locationCode '${locCode}'`, rawRowJson: r });
          continue;
        }
        out.locationId = l.id;
      }
      if (empTypeCode) {
        const et = empTypeByCode.get(empTypeCode);
        if (!et) {
          errors.push({ rowNumber: row.rowNumber, field: 'employmentTypeCode', errorMessage: `Unknown employmentTypeCode '${empTypeCode}'`, rawRowJson: r });
          continue;
        }
        out.employmentTypeId = et.id;
      }
      if (policyCode) {
        const p = policyByCode.get(policyCode);
        if (!p) {
          errors.push({ rowNumber: row.rowNumber, field: 'leavePolicyCode', errorMessage: `Unknown leavePolicyCode '${policyCode}'`, rawRowJson: r });
          continue;
        }
        out.leavePolicyId = p.id;
      }
      if (mgrCode) {
        const mgr = empByCode.get(mgrCode);
        if (!mgr || mgr.id === emp.id) {
          errors.push({ rowNumber: row.rowNumber, field: 'reportingManagerEmployeeId', errorMessage: `Invalid reportingManagerEmployeeId '${mgrCode}'`, rawRowJson: r });
          continue;
        }
        out.reportingManagerId = mgr.id;
      }
      if (phone) out.phone = phone;

      seenEmp.add(emp.id);
      updateRows.push(out);
    }
    validRows = updateRows;
  }

  const job = await prisma.$transaction(async (tx) => {
    const created = await tx.importJob.create({
      data: {
        organizationId,
        importType: params.importType,
        fileName: params.fileName,
        status: ImportJobStatus.PREVIEWED,
        totalRows: parsed.rows.length,
        validRows: validRows.length,
        failedRows: errors.length,
        duplicateRows,
        previewDataJson: validRows as unknown as Prisma.InputJsonValue,
        createdById: auth.userId,
      },
    });

    if (errors.length > 0) {
      await tx.importError.createMany({
        data: errors.map((e) => ({
          organizationId,
          importJobId: created.id,
          rowNumber: e.rowNumber,
          field: e.field,
          errorMessage: e.errorMessage.slice(0, 490),
          rawRowJson: e.rawRowJson as unknown as Prisma.InputJsonValue,
        })),
      });
    }

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'IMPORT_JOB_PREVIEWED',
      entityType: 'import_job',
      entityId: created.id,
      newValues: {
        importType: params.importType,
        fileName: params.fileName,
        totalRows: parsed.rows.length,
        validRows: validRows.length,
        failedRows: errors.length,
        duplicateRows,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return created;
  });

  return {
    job: {
      id: job.id,
      importType: job.importType,
      fileName: job.fileName,
      status: job.status,
      totalRows: job.totalRows,
      validRows: job.validRows,
      failedRows: job.failedRows,
      duplicateRows: job.duplicateRows,
      createdAt: job.createdAt,
    },
    previewRows: validRows.slice(0, 50),
    errors,
  };
}

export async function confirmImportJob(
  auth: AuthContext,
  jobId: string,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const organizationId = auth.organizationId;
  const existingJob = await prisma.importJob.findFirst({
    where: { id: jobId, organizationId },
  });
  if (!existingJob) throw new NotFoundError('Import job not found');
  if (existingJob.status !== ImportJobStatus.PREVIEWED) {
    throw new ConflictError(`Import job has already been finalized (${existingJob.status})`, ERROR_CODES.CONFLICT);
  }

  const rawRows = (existingJob.previewDataJson as unknown[]) ?? [];
  if (rawRows.length === 0) {
    const failedJob = await prisma.importJob.update({
      where: { id: existingJob.id },
      data: {
        status: ImportJobStatus.FAILED,
        confirmedById: auth.userId,
        confirmedAt: new Date(),
        summaryJson: { committedRows: 0, message: 'No valid rows to import' },
      },
    });
    return { job: failedJob, committedRows: 0, runtimeErrors: [] };
  }

  const runtimeErrors: Array<{ rowNumber: number; errorMessage: string }> = [];
  let committedRows = 0;

  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status FROM import_jobs
      WHERE id = ${jobId}::uuid AND organization_id = ${organizationId}::uuid
      FOR UPDATE
    `;
    if (!locked[0] || locked[0].status !== ImportJobStatus.PREVIEWED) {
      throw new ConflictError('Import job is already confirmed or unavailable', ERROR_CODES.CONFLICT);
    }

    if (existingJob.importType === ImportType.EMPLOYEES) {
      const empRole = await tx.role.findFirst({
        where: { organizationId, code: SYSTEM_ROLES.EMPLOYEE },
        select: { id: true },
      });
      const createdByEmpCode = new Map<string, string>();
      const existingProfs = await tx.employeeProfile.findMany({
        where: { organizationId },
        select: { id: true, employeeId: true },
      });
      for (const p of existingProfs) {
        createdByEmpCode.set(p.employeeId.toUpperCase(), p.id);
      }

      for (const item of rawRows as ValidEmployeeImportRow[]) {
        const joinDateObj = new Date(`${item.joiningDate}T00:00:00.000Z`);
        const rawToken = generateRandomToken(32);

        const user = await tx.user.create({
          data: {
            organizationId,
            officialEmail: item.officialEmail,
            employeeCodeLogin: item.employeeId,
            status: AccountStatus.PENDING_INVITE,
          },
        });
        if (empRole) {
          await tx.userRole.create({
            data: { organizationId, userId: user.id, roleId: empRole.id, assignedById: auth.userId },
          });
        }

        const profile = await tx.employeeProfile.create({
          data: {
            organizationId,
            userId: user.id,
            employeeId: item.employeeId,
            legalName: item.legalName,
            officialEmail: item.officialEmail,
            phone: item.phone,
            joiningDate: joinDateObj,
            employmentStatus: item.employmentStatus,
            employmentTypeId: item.employmentTypeId,
            departmentId: item.departmentId,
            designationId: item.designationId,
            locationId: item.locationId,
            country: item.country,
            timezone: item.timezone,
            workScheduleId: item.workScheduleId,
            holidayCalendarId: item.holidayCalendarId,
            leavePolicyId: item.leavePolicyId,
          },
        });
        createdByEmpCode.set(profile.employeeId.toUpperCase(), profile.id);

        if (item.reportingManagerEmployeeId) {
          const mgrId = createdByEmpCode.get(item.reportingManagerEmployeeId.toUpperCase());
          if (mgrId && mgrId !== profile.id) {
            await tx.reportingRelationship.create({
              data: {
                organizationId,
                employeeId: profile.id,
                managerId: mgrId,
                relationshipType: RelationshipType.PRIMARY,
                effectiveFrom: joinDateObj,
              },
            });
          }
        }

        if (item.leavePolicyId) {
          await tx.employeeLeavePolicy.create({
            data: {
              organizationId,
              employeeId: profile.id,
              policyId: item.leavePolicyId,
              effectiveFrom: joinDateObj,
              assignedById: auth.userId,
            },
          });
          await initializeProratedBalancesForEmployee(tx, {
            organizationId,
            employeeId: profile.id,
            employmentTypeId: profile.employmentTypeId,
            employmentStatus: profile.employmentStatus,
            effectiveDate: joinDateObj,
            leavePolicyId: item.leavePolicyId,
            actorId: auth.userId,
            mode: 'ONBOARDING',
          });
        }

        await tx.employeeEmploymentHistory.create({
          data: {
            organizationId,
            employeeId: profile.id,
            changeType: 'ONBOARDED',
            effectiveDate: joinDateObj,
            newSnapshotJson: profile as unknown as Prisma.InputJsonValue,
            reason: `Bulk imported (${existingJob.fileName})`,
            changedById: auth.userId,
          },
        });

        await tx.verificationToken.create({
          data: {
            organizationId,
            userId: user.id,
            purpose: TokenPurpose.INVITE_ACTIVATION,
            tokenHash: sha256(rawToken),
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
          },
        });

        committedRows += 1;
      }
    } else if (existingJob.importType === ImportType.OPENING_BALANCES) {
      for (const item of rawRows as ValidOpeningBalanceRow[]) {
        const txType = item.txType === 'ADJUSTMENT' ? LedgerTxType.ADJUSTMENT : LedgerTxType.OPENING;
        const periodKey =
          txType === LedgerTxType.OPENING ? `OPENING-${item.leaveYear}` : undefined;
        const ledgerRes = await postLedgerTransaction(tx, {
          organizationId,
          employeeId: item.employeeProfileId,
          leaveTypeId: item.leaveTypeId,
          leaveYear: item.leaveYear,
          txType,
          amount: item.amount,
          periodKey,
          idempotencyKey: `import:${existingJob.id}:row-${item.rowNumber}`,
          reason: item.reason,
          actorId: auth.userId,
        });

        if (txType === LedgerTxType.ADJUSTMENT && !ledgerRes.replayed) {
          await tx.leaveAdjustment.create({
            data: {
              organizationId,
              employeeId: item.employeeProfileId,
              leaveTypeId: item.leaveTypeId,
              leaveYear: item.leaveYear,
              adjustmentType: item.amount >= 0 ? LeaveAdjustmentType.CREDIT : LeaveAdjustmentType.DEBIT,
              amount: item.amount,
              reason: item.reason,
              ledgerTxId: ledgerRes.transaction.id,
              actorId: auth.userId,
            },
          });
        }
        committedRows += 1;
      }
    } else if (existingJob.importType === ImportType.HOLIDAYS) {
      for (const item of rawRows as ValidHolidayRow[]) {
        await tx.holiday.create({
          data: {
            organizationId,
            holidayCalendarId: item.holidayCalendarId,
            name: item.name,
            date: new Date(`${item.date}T00:00:00.000Z`),
            holidayType: item.holidayType,
            isHalfDay: item.isHalfDay,
            description: item.description,
          },
        });
        committedRows += 1;
      }
    } else if (existingJob.importType === ImportType.EMPLOYEE_UPDATES) {
      for (const item of rawRows as ValidEmployeeUpdateRow[]) {
        const existingEmp = await tx.employeeProfile.findFirst({
          where: { id: item.employeeProfileId, organizationId },
        });
        if (!existingEmp) continue;

        const effDate = new Date(`${item.effectiveDate}T00:00:00.000Z`);
        const updatedEmp = await tx.employeeProfile.update({
          where: { id: existingEmp.id },
          data: {
            ...(item.departmentId ? { departmentId: item.departmentId } : {}),
            ...(item.designationId ? { designationId: item.designationId } : {}),
            ...(item.locationId ? { locationId: item.locationId } : {}),
            ...(item.employmentTypeId ? { employmentTypeId: item.employmentTypeId } : {}),
            ...(item.leavePolicyId ? { leavePolicyId: item.leavePolicyId } : {}),
            ...(item.phone !== undefined ? { phone: item.phone } : {}),
          },
        });

        if (item.leavePolicyId && item.leavePolicyId !== existingEmp.leavePolicyId) {
          await tx.employeeLeavePolicy.updateMany({
            where: { organizationId, employeeId: existingEmp.id, effectiveTo: null },
            data: { effectiveTo: new Date(effDate.getTime() - 86_400_000) },
          });
          await tx.employeeLeavePolicy.create({
            data: {
              organizationId,
              employeeId: existingEmp.id,
              policyId: item.leavePolicyId,
              effectiveFrom: effDate,
              assignedById: auth.userId,
            },
          });
        }

        if (item.reportingManagerId) {
          await tx.reportingRelationship.updateMany({
            where: {
              organizationId,
              employeeId: existingEmp.id,
              relationshipType: RelationshipType.PRIMARY,
              effectiveTo: null,
            },
            data: { effectiveTo: new Date(effDate.getTime() - 86_400_000) },
          });
          await tx.reportingRelationship.create({
            data: {
              organizationId,
              employeeId: existingEmp.id,
              managerId: item.reportingManagerId,
              relationshipType: RelationshipType.PRIMARY,
              effectiveFrom: effDate,
            },
          });
        }

        await tx.employeeEmploymentHistory.create({
          data: {
            organizationId,
            employeeId: existingEmp.id,
            changeType: 'TRANSFERRED',
            effectiveDate: effDate,
            oldSnapshotJson: existingEmp as unknown as Prisma.InputJsonValue,
            newSnapshotJson: updatedEmp as unknown as Prisma.InputJsonValue,
            reason: item.reason,
            changedById: auth.userId,
          },
        });

        committedRows += 1;
      }
    }

    const finalStatus =
      existingJob.failedRows > 0
        ? committedRows > 0
          ? ImportJobStatus.PARTIALLY_COMPLETED
          : ImportJobStatus.FAILED
        : ImportJobStatus.COMPLETED;

    const updatedJob = await tx.importJob.update({
      where: { id: existingJob.id },
      data: {
        status: finalStatus,
        confirmedById: auth.userId,
        confirmedAt: new Date(),
        summaryJson: { committedRows, failedRows: existingJob.failedRows },
      },
    });

    await recordAuditLog(tx, {
      organizationId,
      actorId: auth.userId,
      action: 'IMPORT_JOB_CONFIRMED',
      entityType: 'import_job',
      entityId: updatedJob.id,
      newValues: {
        importType: updatedJob.importType,
        status: finalStatus,
        committedRows,
        failedRows: existingJob.failedRows,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return updatedJob;
  });

  return { job: result, committedRows, runtimeErrors };
}

export async function listImportJobs(
  auth: AuthContext,
  query: z.infer<typeof listImportJobsQuerySchema>,
) {
  const where: Prisma.ImportJobWhereInput = {
    organizationId: auth.organizationId,
    ...(query.importType ? { importType: query.importType } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search ? { fileName: { contains: query.search, mode: 'insensitive' } } : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    prisma.importJob.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: query.sortOrder },
      select: {
        id: true,
        importType: true,
        fileName: true,
        status: true,
        totalRows: true,
        validRows: true,
        failedRows: true,
        duplicateRows: true,
        summaryJson: true,
        confirmedAt: true,
        createdAt: true,
        createdBy: { select: { id: true, officialEmail: true } },
      },
    }),
    prisma.importJob.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
}

export async function getImportJobDetail(auth: AuthContext, jobId: string) {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, organizationId: auth.organizationId },
    include: {
      errors: { orderBy: { rowNumber: 'asc' } },
      createdBy: { select: { id: true, officialEmail: true } },
      confirmedBy: { select: { id: true, officialEmail: true } },
    },
  });
  if (!job) throw new NotFoundError('Import job not found');
  return job;
}

export async function getImportJobErrors(auth: AuthContext, jobId: string, format: 'json' | 'csv') {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, organizationId: auth.organizationId },
    select: { id: true, fileName: true },
  });
  if (!job) throw new NotFoundError('Import job not found');

  const errors = await prisma.importError.findMany({
    where: { organizationId: auth.organizationId, importJobId: job.id },
    orderBy: { rowNumber: 'asc' },
  });

  if (format === 'csv') {
    return {
      csv: buildImportErrorsCsv(errors),
      fileName: `import-errors-${job.id}.csv`,
    };
  }
  return { errors };
}

export async function exportEmployeesData(auth: AuthContext, format: 'csv' | 'xlsx') {
  const employees = await prisma.employeeProfile.findMany({
    where: { organizationId: auth.organizationId, deletedAt: null },
    include: {
      department: { select: { code: true } },
      designation: { select: { code: true } },
      location: { select: { code: true } },
      employmentType: { select: { code: true } },
      leavePolicy: { select: { code: true } },
      managers: {
        where: { relationshipType: RelationshipType.PRIMARY, effectiveTo: null },
        include: { manager: { select: { employeeId: true } } },
        take: 1,
      },
    },
    orderBy: { employeeId: 'asc' },
  });

  const rows = employees.map((e) => ({
    employeeId: e.employeeId,
    legalName: e.legalName,
    officialEmail: e.officialEmail,
    joiningDate: dateToIsoUtc(e.joiningDate),
    lastWorkingDate: e.lastWorkingDate ? dateToIsoUtc(e.lastWorkingDate) : '',
    employmentStatus: e.employmentStatus,
    departmentCode: e.department.code,
    designationCode: e.designation.code,
    locationCode: e.location.code,
    employmentTypeCode: e.employmentType.code,
    country: e.country,
    timezone: e.timezone,
    leavePolicyCode: e.leavePolicy?.code ?? '',
    reportingManagerEmployeeId: e.managers[0]?.manager.employeeId ?? '',
  }));

  if (format === 'xlsx') {
    return {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: 'elms-employees-export.xlsx',
      body: await buildEmployeesXlsx(rows),
    };
  }
  return {
    contentType: 'text/csv; charset=utf-8',
    fileName: 'elms-employees-export.csv',
    body: buildEmployeesCsv(rows),
  };
}
