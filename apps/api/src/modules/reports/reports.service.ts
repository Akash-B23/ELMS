import {
  ApprovalAssignmentStatus,
  DataScope,
  EncashmentStatus,
  ExportFormat,
  ExportJobStatus,
  ExportReportType,
  LeaveApplicationStatus,
  LeaveCategory,
  LedgerTxType,
  Prisma,
} from '@prisma/client';
import { PERMISSIONS, type LeaveYearType } from '@elms/shared';
import type { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import {
  assertEmployeeInScope,
  buildEmployeeScopeFilter,
  canReadSensitiveForEmployee,
} from '../../utils/scope.js';
import { generatePrivateSignedUrl, readPrivateExport, savePrivateExport } from '../../utils/storage.js';
import {
  computeLeaveYearBounds,
  dateToIsoUtc,
  getTodayIsoInTimezone,
} from '../../engines/leave-calculation/index.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  computeEntitledUnits,
  computeLedgerAvailable,
  computeLedgerReconciliationDelta,
  computeUtilizationPct,
  detectOverlappingAbsences,
  round2,
  round3,
} from './reports.calc.js';
import { buildReportCsv, buildReportPdf, type ExportColumn } from './reports.export.js';
import type {
  absenceTrendsQuerySchema,
  createExportBodySchema,
  departmentSummaryQuerySchema,
  encashmentReportQuerySchema,
  listExportsQuerySchema,
  pendingApprovalsReportQuerySchema,
  personalStatementQuerySchema,
  teamUtilizationQuerySchema,
  utilizationQuerySchema,
} from './reports.schema.js';
import { enqueueReportExportJob, isReportExportQueueReady } from './reports.export.worker.js';

const PENDING_LEAVE_STATUSES: LeaveApplicationStatus[] = [
  LeaveApplicationStatus.SUBMITTED,
  LeaveApplicationStatus.PENDING_APPROVAL,
  LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
  LeaveApplicationStatus.PENDING_HR_REVIEW,
  LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
  LeaveApplicationStatus.PARTIALLY_APPROVED,
  LeaveApplicationStatus.CANCELLATION_REQUESTED,
  LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
];

const ACTIVE_CALENDAR_STATUSES: LeaveApplicationStatus[] = [
  LeaveApplicationStatus.APPROVED,
  ...PENDING_LEAVE_STATUSES,
];

async function resolveOrgContext(organizationId: string, requestedYear?: number) {
  const org = await prisma.organization.findFirst({
    where: { id: organizationId },
    include: { settings: true },
  });
  if (!org) throw new NotFoundError('Organization not found');
  const timezone = org.defaultTimezone || 'UTC';
  const todayIso = getTodayIsoInTimezone(timezone);
  const leaveYearType = (org.settings?.leaveYearType ?? 'CALENDAR') as LeaveYearType;
  const leaveYearStartMonth = org.settings?.leaveYearStartMonth ?? 1;
  const bounds = computeLeaveYearBounds(todayIso, leaveYearType, leaveYearStartMonth);
  const leaveYear = requestedYear ?? bounds.leaveYear;
  return {
    organization: org,
    timezone,
    todayIso,
    leaveYear,
    leaveYearType,
    leaveYearStartMonth,
  };
}

function buildEmployeeFilter(
  auth: AuthContext,
  scope: DataScope,
  filters: {
    departmentId?: string;
    locationId?: string;
    search?: string;
    employeeId?: string;
  },
): Prisma.EmployeeProfileWhereInput {
  const scopeFilter = buildEmployeeScopeFilter(auth, scope);
  return {
    organizationId: auth.organizationId,
    deletedAt: null,
    AND: [
      scopeFilter,
      ...(filters.employeeId ? [{ id: filters.employeeId }] : []),
      ...(filters.departmentId ? [{ departmentId: filters.departmentId }] : []),
      ...(filters.locationId ? [{ locationId: filters.locationId }] : []),
      ...(filters.search
        ? [
            {
              OR: [
                { legalName: { contains: filters.search, mode: 'insensitive' as const } },
                { employeeId: { contains: filters.search, mode: 'insensitive' as const } },
                { officialEmail: { contains: filters.search, mode: 'insensitive' as const } },
              ],
            },
          ]
        : []),
    ],
  };
}

export async function getPersonalStatement(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof personalStatementQuerySchema>,
) {
  const targetEmployeeId = query.employeeId ?? auth.employeeProfileId;
  if (!targetEmployeeId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }

  const employee = await assertEmployeeInScope(auth, scope, targetEmployeeId);
  const { leaveYear } = await resolveOrgContext(auth.organizationId, query.year);
  const canReadSensitive = canReadSensitiveForEmployee(auth, employee);

  const [dept, desig, loc, accounts, transactions, applications] = await Promise.all([
    prisma.department.findFirst({ where: { id: employee.departmentId }, select: { name: true, code: true } }),
    prisma.designation.findFirst({ where: { id: employee.designationId }, select: { name: true, code: true } }),
    prisma.location.findFirst({ where: { id: employee.locationId }, select: { name: true, code: true } }),
    prisma.leaveBalanceAccount.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
      },
      include: {
        leaveType: {
          select: { id: true, code: true, name: true, displayColor: true, category: true, isPaid: true },
        },
      },
      orderBy: { leaveType: { name: 'asc' } },
    }),
    prisma.leaveBalanceTransaction.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        balanceAccount: { leaveYear },
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
      },
      include: {
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        leaveApplication: { select: { id: true, referenceNumber: true } },
        reversedTransaction: { select: { id: true, txType: true, amount: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.leaveApplication.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
      },
      include: {
        leaveType: {
          select: { id: true, code: true, name: true, displayColor: true, category: true, isPaid: true },
        },
      },
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);

  // Reconcile account buckets directly from append-only transactions
  const ledgerMap = new Map<
    string,
    {
      openingBalance: number;
      accrued: number;
      carryForward: number;
      adjusted: number;
      pendingReserved: number;
      consumed: number;
      expired: number;
      encashed: number;
    }
  >();

  for (const tx of transactions) {
    let bucket = ledgerMap.get(tx.balanceAccountId);
    if (!bucket) {
      bucket = {
        openingBalance: 0,
        accrued: 0,
        carryForward: 0,
        adjusted: 0,
        pendingReserved: 0,
        consumed: 0,
        expired: 0,
        encashed: 0,
      };
      ledgerMap.set(tx.balanceAccountId, bucket);
    }
    const amt = Number(tx.amount);
    switch (tx.txType) {
      case LedgerTxType.OPENING:
        bucket.openingBalance = round3(bucket.openingBalance + amt);
        break;
      case LedgerTxType.ACCRUAL:
        bucket.accrued = round3(bucket.accrued + amt);
        break;
      case LedgerTxType.CARRY_FORWARD:
        bucket.carryForward = round3(bucket.carryForward + amt);
        break;
      case LedgerTxType.ADJUSTMENT:
        bucket.adjusted = round3(bucket.adjusted + amt);
        break;
      case LedgerTxType.RESERVE:
        bucket.pendingReserved = round3(bucket.pendingReserved + amt);
        break;
      case LedgerTxType.RELEASE:
        bucket.pendingReserved = round3(bucket.pendingReserved - amt);
        break;
      case LedgerTxType.CONSUME:
        bucket.consumed = round3(bucket.consumed + amt);
        break;
      case LedgerTxType.EXPIRY:
        bucket.expired = round3(bucket.expired + amt);
        break;
      case LedgerTxType.ENCASHMENT:
        bucket.encashed = round3(bucket.encashed + amt);
        break;
      case LedgerTxType.REVERSAL: {
        const revType = tx.reversedTransaction?.txType;
        const revAmt = Number(tx.reversedTransaction?.amount ?? tx.amount);
        if (revType === LedgerTxType.OPENING) bucket.openingBalance = round3(bucket.openingBalance - revAmt);
        else if (revType === LedgerTxType.ACCRUAL) bucket.accrued = round3(bucket.accrued - revAmt);
        else if (revType === LedgerTxType.CARRY_FORWARD) bucket.carryForward = round3(bucket.carryForward - revAmt);
        else if (revType === LedgerTxType.ADJUSTMENT) bucket.adjusted = round3(bucket.adjusted - revAmt);
        else if (revType === LedgerTxType.RESERVE) bucket.pendingReserved = Math.max(0, round3(bucket.pendingReserved - revAmt));
        else if (revType === LedgerTxType.RELEASE) bucket.pendingReserved = round3(bucket.pendingReserved + revAmt);
        else if (revType === LedgerTxType.CONSUME) bucket.consumed = Math.max(0, round3(bucket.consumed - revAmt));
        else if (revType === LedgerTxType.EXPIRY) bucket.expired = Math.max(0, round3(bucket.expired - revAmt));
        else if (revType === LedgerTxType.ENCASHMENT) bucket.encashed = Math.max(0, round3(bucket.encashed - revAmt));
        break;
      }
    }
  }

  const balances = accounts.map((acc) => {
    const row = {
      openingBalance: Number(acc.openingBalance),
      accrued: Number(acc.accrued),
      carryForward: Number(acc.carryForward),
      adjusted: Number(acc.adjusted),
      pendingReserved: Number(acc.pendingReserved),
      consumed: Number(acc.consumed),
      expired: Number(acc.expired),
      encashed: Number(acc.encashed),
      availableBalance: Number(acc.availableBalance),
    };
    const entitled = computeEntitledUnits(row);
    const ledgerRollup = ledgerMap.get(acc.id);
    const txAvailable = ledgerRollup ? computeLedgerAvailable(ledgerRollup) : 0;
    const formulaDelta = computeLedgerReconciliationDelta(row);
    const txDelta = ledgerRollup ? round3(row.availableBalance - txAvailable) : row.availableBalance;

    return {
      leaveTypeId: acc.leaveTypeId,
      leaveType: acc.leaveType,
      leaveYear: acc.leaveYear,
      ...row,
      entitled,
      utilizationPct: computeUtilizationPct(row.consumed, entitled),
      reconciled: Math.abs(formulaDelta) < 0.001 && Math.abs(txDelta) < 0.001,
      formulaDelta,
      txDelta,
    };
  });

  const totals = balances.reduce(
    (acc, b) => ({
      openingBalance: round3(acc.openingBalance + b.openingBalance),
      accrued: round3(acc.accrued + b.accrued),
      carryForward: round3(acc.carryForward + b.carryForward),
      adjusted: round3(acc.adjusted + b.adjusted),
      entitled: round3(acc.entitled + b.entitled),
      pendingReserved: round3(acc.pendingReserved + b.pendingReserved),
      consumed: round3(acc.consumed + b.consumed),
      expired: round3(acc.expired + b.expired),
      encashed: round3(acc.encashed + b.encashed),
      availableBalance: round3(acc.availableBalance + b.availableBalance),
    }),
    {
      openingBalance: 0,
      accrued: 0,
      carryForward: 0,
      adjusted: 0,
      entitled: 0,
      pendingReserved: 0,
      consumed: 0,
      expired: 0,
      encashed: 0,
      availableBalance: 0,
    },
  );

  return {
    leaveYear,
    employee: {
      id: employee.id,
      employeeId: employee.employeeId,
      legalName: employee.legalName,
      officialEmail: employee.officialEmail,
      employmentStatus: employee.employmentStatus,
      department: dept,
      designation: desig,
      location: loc,
    },
    summary: {
      ...totals,
      utilizationPct: computeUtilizationPct(totals.consumed, totals.entitled),
      allReconciled: balances.every((b) => b.reconciled),
      applicationsCount: applications.length,
      transactionsCount: transactions.length,
    },
    balances,
    transactions: transactions.map((tx) => ({
      id: tx.id,
      createdAt: tx.createdAt,
      txType: tx.txType,
      amount: Number(tx.amount),
      balanceAfter: Number(tx.balanceAfter),
      periodKey: tx.periodKey,
      reason: canReadSensitive ? tx.reason : '[Restricted]',
      leaveType: tx.leaveType,
      referenceNumber: tx.leaveApplication?.referenceNumber ?? null,
    })),
    applications: applications.map((app) => ({
      id: app.id,
      referenceNumber: app.referenceNumber,
      startDate: dateToIsoUtc(app.startDate),
      endDate: dateToIsoUtc(app.endDate),
      workingDays: Number(app.workingDays),
      deductibleUnits: Number(app.deductibleUnits),
      status: app.status,
      reason: canReadSensitive ? app.reason : '[Restricted]',
      leaveType: app.leaveType,
    })),
  };
}

export async function getUtilizationReport(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof utilizationQuerySchema>,
) {
  if (query.employeeId) {
    await assertEmployeeInScope(auth, scope, query.employeeId);
  }
  const { leaveYear } = await resolveOrgContext(auth.organizationId, query.year);
  const employeeWhere = buildEmployeeFilter(auth, scope, {
    departmentId: query.departmentId,
    locationId: query.locationId,
    search: query.search,
    employeeId: query.employeeId,
  });

  const where: Prisma.LeaveBalanceAccountWhereInput = {
    organizationId: auth.organizationId,
    leaveYear,
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    employee: employeeWhere,
  };

  const accounts = await prisma.leaveBalanceAccount.findMany({
    where,
    include: {
      employee: {
        select: {
          id: true,
          employeeId: true,
          legalName: true,
          employmentStatus: true,
          department: { select: { id: true, name: true, code: true } },
          location: { select: { id: true, name: true, code: true } },
        },
      },
      leaveType: {
        select: {
          id: true,
          code: true,
          name: true,
          displayColor: true,
          category: true,
          isPaid: true,
        },
      },
    },
  });

  const approvedWfhApps = await prisma.leaveApplication.findMany({
    where: {
      organizationId: auth.organizationId,
      leaveYear,
      status: LeaveApplicationStatus.APPROVED,
      leaveType: { category: LeaveCategory.WFH },
      ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
      employee: employeeWhere,
    },
    select: {
      employeeId: true,
      leaveTypeId: true,
      deductibleUnits: true,
      workingDays: true,
    },
  });

  const wfhByEmpType = new Map<string, number>();
  for (const app of approvedWfhApps) {
    const key = `${app.employeeId}:${app.leaveTypeId}`;
    const units = Number(app.deductibleUnits) > 0 ? Number(app.deductibleUnits) : Number(app.workingDays);
    wfhByEmpType.set(key, round3((wfhByEmpType.get(key) ?? 0) + units));
  }

  const allRows = accounts.map((acc) => {
    const bucket = {
      openingBalance: Number(acc.openingBalance),
      accrued: Number(acc.accrued),
      carryForward: Number(acc.carryForward),
      adjusted: Number(acc.adjusted),
      pendingReserved: Number(acc.pendingReserved),
      consumed: Number(acc.consumed),
      expired: Number(acc.expired),
      encashed: Number(acc.encashed),
      availableBalance: Number(acc.availableBalance),
    };
    const entitled = computeEntitledUnits(bucket);
    const utilizationPct = computeUtilizationPct(bucket.consumed, entitled);
    const reconciliationDelta = computeLedgerReconciliationDelta(bucket);
    const isWfh = acc.leaveType.category === LeaveCategory.WFH;
    const paidDays = !isWfh && acc.leaveType.isPaid ? bucket.consumed : 0;
    const unpaidDays = !isWfh && !acc.leaveType.isPaid ? bucket.consumed : 0;
    const wfhDays = isWfh
      ? Math.max(bucket.consumed, wfhByEmpType.get(`${acc.employeeId}:${acc.leaveTypeId}`) ?? 0)
      : 0;

    return {
      accountId: acc.id,
      leaveYear: acc.leaveYear,
      employee: acc.employee,
      leaveType: acc.leaveType,
      ...bucket,
      entitled,
      utilizationPct,
      paidDays,
      unpaidDays,
      wfhDays,
      reconciliationDelta,
    };
  });

  const dir = query.sortOrder === 'desc' ? -1 : 1;
  allRows.sort((a, b) => {
    switch (query.sortBy) {
      case 'employeeId':
        return a.employee.employeeId.localeCompare(b.employee.employeeId) * dir;
      case 'leaveTypeName':
        return a.leaveType.name.localeCompare(b.leaveType.name) * dir;
      case 'consumed':
        return (a.consumed - b.consumed) * dir;
      case 'availableBalance':
        return (a.availableBalance - b.availableBalance) * dir;
      case 'utilizationPct':
        return (a.utilizationPct - b.utilizationPct) * dir;
      case 'employeeName':
      default:
        return (
          a.employee.legalName.localeCompare(b.employee.legalName) * dir ||
          a.leaveType.name.localeCompare(b.leaveType.name)
        );
    }
  });

  const summaryTotals = allRows.reduce(
    (s, r) => ({
      totalOpening: round3(s.totalOpening + r.openingBalance),
      totalAccrued: round3(s.totalAccrued + r.accrued),
      totalCarryForward: round3(s.totalCarryForward + r.carryForward),
      totalAdjusted: round3(s.totalAdjusted + r.adjusted),
      totalEntitled: round3(s.totalEntitled + r.entitled),
      totalPendingReserved: round3(s.totalPendingReserved + r.pendingReserved),
      totalConsumed: round3(s.totalConsumed + r.consumed),
      totalExpired: round3(s.totalExpired + r.expired),
      totalEncashed: round3(s.totalEncashed + r.encashed),
      totalAvailable: round3(s.totalAvailable + r.availableBalance),
      paidDays: round3(s.paidDays + r.paidDays),
      unpaidDays: round3(s.unpaidDays + r.unpaidDays),
      wfhDays: round3(s.wfhDays + r.wfhDays),
      reconciliationDelta: round3(s.reconciliationDelta + Math.abs(r.reconciliationDelta)),
    }),
    {
      totalOpening: 0,
      totalAccrued: 0,
      totalCarryForward: 0,
      totalAdjusted: 0,
      totalEntitled: 0,
      totalPendingReserved: 0,
      totalConsumed: 0,
      totalExpired: 0,
      totalEncashed: 0,
      totalAvailable: 0,
      paidDays: 0,
      unpaidDays: 0,
      wfhDays: 0,
      reconciliationDelta: 0,
    },
  );

  const uniqueEmployees = new Set(allRows.map((r) => r.employee.id));
  const total = allRows.length;
  const startIdx = (query.page - 1) * query.limit;
  const items = allRows.slice(startIdx, startIdx + query.limit);

  return {
    leaveYear,
    scope,
    summary: {
      ...summaryTotals,
      employeeCount: uniqueEmployees.size,
      accountCount: total,
      overallUtilizationPct: computeUtilizationPct(
        summaryTotals.totalConsumed,
        summaryTotals.totalEntitled,
      ),
      reconciled: summaryTotals.reconciliationDelta < 0.001,
    },
    items,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function getTeamUtilizationReport(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof teamUtilizationQuerySchema>,
) {
  const { leaveYear, todayIso } = await resolveOrgContext(auth.organizationId, query.year);
  const windowStartIso = query.fromDate ?? todayIso;
  const windowEndDate = query.toDate
    ? query.toDate
    : dateToIsoUtc(new Date(Date.parse(`${windowStartIso}T00:00:00Z`) + 30 * 86_400_000));

  const employeeWhere = buildEmployeeFilter(auth, scope, { search: query.search });
  const members = await prisma.employeeProfile.findMany({
    where: employeeWhere,
    orderBy: { legalName: 'asc' },
    include: {
      department: { select: { id: true, name: true, code: true } },
      designation: { select: { id: true, name: true } },
      balanceAccounts: {
        where: {
          leaveYear,
          ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        },
        include: {
          leaveType: { select: { id: true, code: true, name: true, displayColor: true, isPaid: true, category: true } },
        },
      },
    },
  });

  const memberIds = members.map((m) => m.id);
  const windowStartDate = new Date(`${windowStartIso}T00:00:00.000Z`);
  const windowEndDateObj = new Date(`${windowEndDate}T00:00:00.000Z`);

  const leavesInWindow = memberIds.length
    ? await prisma.leaveApplication.findMany({
        where: {
          organizationId: auth.organizationId,
          employeeId: { in: memberIds },
          status: { in: ACTIVE_CALENDAR_STATUSES },
          startDate: { lte: windowEndDateObj },
          endDate: { gte: windowStartDate },
          ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        },
        include: {
          employee: { select: { id: true, employeeId: true, legalName: true, departmentId: true, locationId: true } },
          leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        },
        orderBy: { startDate: 'asc' },
      })
    : [];

  const overlaps = detectOverlappingAbsences(
    leavesInWindow.map((l) => ({
      leaveId: l.id,
      referenceNumber: l.referenceNumber,
      employeeId: l.employeeId,
      employeeCode: l.employee.employeeId,
      employeeName: l.employee.legalName,
      leaveTypeCode: l.leaveType.code,
      leaveTypeName: l.leaveType.name,
      status: l.status,
      startDate: dateToIsoUtc(l.startDate),
      endDate: dateToIsoUtc(l.endDate),
      deductibleUnits: Number(l.deductibleUnits),
    })),
    windowStartIso,
    windowEndDate,
  );

  const memberRows = members.map((m) => {
    let entitled = 0;
    let consumed = 0;
    let pendingReserved = 0;
    let availableBalance = 0;
    for (const acc of m.balanceAccounts) {
      entitled = round3(
        entitled +
          Number(acc.openingBalance) +
          Number(acc.accrued) +
          Number(acc.carryForward) +
          Number(acc.adjusted),
      );
      consumed = round3(consumed + Number(acc.consumed));
      pendingReserved = round3(pendingReserved + Number(acc.pendingReserved));
      availableBalance = round3(availableBalance + Number(acc.availableBalance));
    }
    return {
      employeeId: m.id,
      employeeCode: m.employeeId,
      legalName: m.legalName,
      department: m.department,
      designation: m.designation,
      entitled,
      consumed,
      pendingReserved,
      availableBalance,
      utilizationPct: computeUtilizationPct(consumed, entitled),
      upcomingLeavesCount: leavesInWindow.filter((l) => l.employeeId === m.id).length,
    };
  });

  const summary = memberRows.reduce(
    (s, m) => ({
      totalEntitled: round3(s.totalEntitled + m.entitled),
      totalConsumed: round3(s.totalConsumed + m.consumed),
      totalPendingReserved: round3(s.totalPendingReserved + m.pendingReserved),
      totalAvailable: round3(s.totalAvailable + m.availableBalance),
    }),
    { totalEntitled: 0, totalConsumed: 0, totalPendingReserved: 0, totalAvailable: 0 },
  );

  return {
    leaveYear,
    window: { fromDate: windowStartIso, toDate: windowEndDate },
    summary: {
      teamCount: members.length,
      ...summary,
      teamUtilizationPct: computeUtilizationPct(summary.totalConsumed, summary.totalEntitled),
      overlappingDaysCount: overlaps.length,
      upcomingAbsencesCount: leavesInWindow.length,
    },
    members: memberRows,
    overlaps,
    upcomingAbsences: leavesInWindow.map((l) => {
      const canSeeReason = canReadSensitiveForEmployee(auth, l.employee);
      return {
        id: l.id,
        referenceNumber: l.referenceNumber,
        startDate: dateToIsoUtc(l.startDate),
        endDate: dateToIsoUtc(l.endDate),
        deductibleUnits: Number(l.deductibleUnits),
        status: l.status,
        reason: canSeeReason ? l.reason : '[Restricted]',
        employee: {
          id: l.employee.id,
          employeeId: l.employee.employeeId,
          legalName: l.employee.legalName,
        },
        leaveType: l.leaveType,
      };
    }),
  };
}

export async function getDepartmentSummaryReport(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof departmentSummaryQuerySchema>,
) {
  const { leaveYear } = await resolveOrgContext(auth.organizationId, query.year);
  const employeeWhere = buildEmployeeFilter(auth, scope, { locationId: query.locationId });

  const [departments, employees, accounts, applications] = await Promise.all([
    prisma.department.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true },
    }),
    prisma.employeeProfile.findMany({
      where: employeeWhere,
      select: { id: true, departmentId: true },
    }),
    prisma.leaveBalanceAccount.findMany({
      where: {
        organizationId: auth.organizationId,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        employee: employeeWhere,
      },
      include: {
        employee: { select: { departmentId: true } },
        leaveType: { select: { isPaid: true, category: true } },
      },
    }),
    prisma.leaveApplication.findMany({
      where: {
        organizationId: auth.organizationId,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        employee: employeeWhere,
      },
      select: {
        status: true,
        deductibleUnits: true,
        workingDays: true,
        employee: { select: { departmentId: true } },
        leaveType: { select: { category: true } },
      },
    }),
  ]);

  const map = new Map<
    string,
    {
      departmentId: string;
      departmentCode: string;
      departmentName: string;
      headcount: number;
      openingBalance: number;
      accrued: number;
      carryForward: number;
      adjusted: number;
      entitled: number;
      pendingReserved: number;
      consumed: number;
      expired: number;
      encashed: number;
      availableBalance: number;
      paidDays: number;
      unpaidDays: number;
      wfhDays: number;
      approvedCount: number;
      pendingCount: number;
      rejectedCount: number;
      cancelledCount: number;
      reconciliationDelta: number;
    }
  >();

  for (const d of departments) {
    map.set(d.id, {
      departmentId: d.id,
      departmentCode: d.code,
      departmentName: d.name,
      headcount: 0,
      openingBalance: 0,
      accrued: 0,
      carryForward: 0,
      adjusted: 0,
      entitled: 0,
      pendingReserved: 0,
      consumed: 0,
      expired: 0,
      encashed: 0,
      availableBalance: 0,
      paidDays: 0,
      unpaidDays: 0,
      wfhDays: 0,
      approvedCount: 0,
      pendingCount: 0,
      rejectedCount: 0,
      cancelledCount: 0,
      reconciliationDelta: 0,
    });
  }

  for (const e of employees) {
    const row = map.get(e.departmentId);
    if (row) row.headcount += 1;
  }

  for (const acc of accounts) {
    const row = map.get(acc.employee.departmentId);
    if (!row) continue;
    const bucket = {
      openingBalance: Number(acc.openingBalance),
      accrued: Number(acc.accrued),
      carryForward: Number(acc.carryForward),
      adjusted: Number(acc.adjusted),
      pendingReserved: Number(acc.pendingReserved),
      consumed: Number(acc.consumed),
      expired: Number(acc.expired),
      encashed: Number(acc.encashed),
      availableBalance: Number(acc.availableBalance),
    };
    row.openingBalance = round3(row.openingBalance + bucket.openingBalance);
    row.accrued = round3(row.accrued + bucket.accrued);
    row.carryForward = round3(row.carryForward + bucket.carryForward);
    row.adjusted = round3(row.adjusted + bucket.adjusted);
    row.entitled = round3(row.entitled + computeEntitledUnits(bucket));
    row.pendingReserved = round3(row.pendingReserved + bucket.pendingReserved);
    row.consumed = round3(row.consumed + bucket.consumed);
    row.expired = round3(row.expired + bucket.expired);
    row.encashed = round3(row.encashed + bucket.encashed);
    row.availableBalance = round3(row.availableBalance + bucket.availableBalance);
    row.reconciliationDelta = round3(
      row.reconciliationDelta + Math.abs(computeLedgerReconciliationDelta(bucket)),
    );
    if (acc.leaveType.category === LeaveCategory.LEAVE) {
      if (acc.leaveType.isPaid) row.paidDays = round3(row.paidDays + bucket.consumed);
      else row.unpaidDays = round3(row.unpaidDays + bucket.consumed);
    }
  }

  for (const app of applications) {
    const row = map.get(app.employee.departmentId);
    if (!row) continue;
    if (app.status === LeaveApplicationStatus.APPROVED) {
      row.approvedCount += 1;
      if (app.leaveType.category === LeaveCategory.WFH) {
        const wfhUnits = Number(app.deductibleUnits) > 0 ? Number(app.deductibleUnits) : Number(app.workingDays);
        row.wfhDays = round3(row.wfhDays + wfhUnits);
      }
    } else if (PENDING_LEAVE_STATUSES.includes(app.status)) {
      row.pendingCount += 1;
    } else if (app.status === LeaveApplicationStatus.REJECTED) {
      row.rejectedCount += 1;
    } else if (
      app.status === LeaveApplicationStatus.CANCELLED ||
      app.status === LeaveApplicationStatus.WITHDRAWN
    ) {
      row.cancelledCount += 1;
    }
  }

  const rows = Array.from(map.values())
    .filter((r) => scope === DataScope.ORGANIZATION || r.headcount > 0)
    .map((r) => ({
      ...r,
      utilizationPct: computeUtilizationPct(r.consumed, r.entitled),
      reconciled: r.reconciliationDelta < 0.001,
    }));

  const totals = rows.reduce(
    (s, r) => ({
      headcount: s.headcount + r.headcount,
      entitled: round3(s.entitled + r.entitled),
      consumed: round3(s.consumed + r.consumed),
      pendingReserved: round3(s.pendingReserved + r.pendingReserved),
      availableBalance: round3(s.availableBalance + r.availableBalance),
      paidDays: round3(s.paidDays + r.paidDays),
      unpaidDays: round3(s.unpaidDays + r.unpaidDays),
      wfhDays: round3(s.wfhDays + r.wfhDays),
      approvedCount: s.approvedCount + r.approvedCount,
      pendingCount: s.pendingCount + r.pendingCount,
      rejectedCount: s.rejectedCount + r.rejectedCount,
      reconciliationDelta: round3(s.reconciliationDelta + r.reconciliationDelta),
    }),
    {
      headcount: 0,
      entitled: 0,
      consumed: 0,
      pendingReserved: 0,
      availableBalance: 0,
      paidDays: 0,
      unpaidDays: 0,
      wfhDays: 0,
      approvedCount: 0,
      pendingCount: 0,
      rejectedCount: 0,
      reconciliationDelta: 0,
    },
  );

  return {
    leaveYear,
    scope,
    summary: {
      ...totals,
      departmentCount: rows.length,
      overallUtilizationPct: computeUtilizationPct(totals.consumed, totals.entitled),
      reconciled: totals.reconciliationDelta < 0.001,
    },
    departments: rows,
  };
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function getAbsenceTrendsReport(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof absenceTrendsQuerySchema>,
) {
  const { leaveYear } = await resolveOrgContext(auth.organizationId, query.year);
  const employeeWhere = buildEmployeeFilter(auth, scope, {
    departmentId: query.departmentId,
    locationId: query.locationId,
  });

  const [applications, prevYearApps, ledgerConsumeAgg] = await Promise.all([
    prisma.leaveApplication.findMany({
      where: {
        organizationId: auth.organizationId,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        employee: employeeWhere,
      },
      include: {
        leaveType: {
          select: { id: true, code: true, name: true, displayColor: true, category: true, isPaid: true },
        },
        days: {
          select: { date: true, dayType: true, unitValue: true },
        },
      },
    }),
    prisma.leaveApplication.findMany({
      where: {
        organizationId: auth.organizationId,
        leaveYear: leaveYear - 1,
        status: LeaveApplicationStatus.APPROVED,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        employee: employeeWhere,
      },
      select: {
        deductibleUnits: true,
        workingDays: true,
        leaveType: { select: { isPaid: true, category: true } },
      },
    }),
    prisma.leaveBalanceAccount.aggregate({
      where: {
        organizationId: auth.organizationId,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        employee: employeeWhere,
      },
      _sum: {
        consumed: true,
        pendingReserved: true,
        availableBalance: true,
      },
    }),
  ]);

  const monthly = MONTH_LABELS.map((label, idx) => ({
    month: idx + 1,
    label,
    paidDays: 0,
    unpaidDays: 0,
    wfhDays: 0,
    totalApprovedDays: 0,
    approvedCount: 0,
    pendingCount: 0,
    rejectedCount: 0,
    cancelledCount: 0,
  }));

  const byLeaveTypeMap = new Map<
    string,
    {
      leaveTypeId: string;
      code: string;
      name: string;
      displayColor: string;
      category: string;
      isPaid: boolean;
      approvedUnits: number;
      pendingUnits: number;
      rejectedCount: number;
      approvedCount: number;
    }
  >();

  const statusCounts = new Map<string, number>();

  for (const app of applications) {
    statusCounts.set(app.status, (statusCounts.get(app.status) ?? 0) + 1);

    let ltEntry = byLeaveTypeMap.get(app.leaveTypeId);
    if (!ltEntry) {
      ltEntry = {
        leaveTypeId: app.leaveType.id,
        code: app.leaveType.code,
        name: app.leaveType.name,
        displayColor: app.leaveType.displayColor,
        category: app.leaveType.category,
        isPaid: app.leaveType.isPaid,
        approvedUnits: 0,
        pendingUnits: 0,
        rejectedCount: 0,
        approvedCount: 0,
      };
      byLeaveTypeMap.set(app.leaveTypeId, ltEntry);
    }

    const startMonthIdx = app.startDate.getUTCMonth();
    const mBucket = monthly[startMonthIdx]!;
    const units = Number(app.deductibleUnits);

    if (app.status === LeaveApplicationStatus.APPROVED) {
      mBucket.approvedCount += 1;
      ltEntry.approvedCount += 1;
      ltEntry.approvedUnits = round3(ltEntry.approvedUnits + units);

      if (app.days.length > 0 && units > 0) {
        // Attribute daily deductible units accurately across months
        const countableDays = app.days.filter(
          (d) => d.dayType === 'WORKING' || d.dayType === 'SANDWICH',
        );
        const rawSum = countableDays.reduce((s, d) => s + Number(d.unitValue), 0);
        const scale = rawSum > 0 ? units / rawSum : 0;
        for (const day of countableDays) {
          const dayMonthIdx = day.date.getUTCMonth();
          const targetMonth = monthly[dayMonthIdx]!;
          const dayUnits = round3(Number(day.unitValue) * scale);
          if (app.leaveType.category === LeaveCategory.WFH) {
            targetMonth.wfhDays = round3(targetMonth.wfhDays + dayUnits);
          } else if (app.leaveType.isPaid) {
            targetMonth.paidDays = round3(targetMonth.paidDays + dayUnits);
            targetMonth.totalApprovedDays = round3(targetMonth.totalApprovedDays + dayUnits);
          } else {
            targetMonth.unpaidDays = round3(targetMonth.unpaidDays + dayUnits);
            targetMonth.totalApprovedDays = round3(targetMonth.totalApprovedDays + dayUnits);
          }
        }
      } else {
        const wfhUnits = app.leaveType.category === LeaveCategory.WFH
          ? (units > 0 ? units : Number(app.workingDays))
          : units;
        if (app.leaveType.category === LeaveCategory.WFH) {
          mBucket.wfhDays = round3(mBucket.wfhDays + wfhUnits);
        } else if (app.leaveType.isPaid) {
          mBucket.paidDays = round3(mBucket.paidDays + units);
          mBucket.totalApprovedDays = round3(mBucket.totalApprovedDays + units);
        } else {
          mBucket.unpaidDays = round3(mBucket.unpaidDays + units);
          mBucket.totalApprovedDays = round3(mBucket.totalApprovedDays + units);
        }
      }
    } else if (PENDING_LEAVE_STATUSES.includes(app.status)) {
      mBucket.pendingCount += 1;
      ltEntry.pendingUnits = round3(ltEntry.pendingUnits + units);
    } else if (app.status === LeaveApplicationStatus.REJECTED) {
      mBucket.rejectedCount += 1;
      ltEntry.rejectedCount += 1;
    } else if (
      app.status === LeaveApplicationStatus.CANCELLED ||
      app.status === LeaveApplicationStatus.WITHDRAWN
    ) {
      mBucket.cancelledCount += 1;
    }
  }

  const prevYearPaid = round3(
    prevYearApps
      .filter((a) => a.leaveType.category === LeaveCategory.LEAVE && a.leaveType.isPaid)
      .reduce((s, a) => s + Number(a.deductibleUnits), 0),
  );
  const prevYearUnpaid = round3(
    prevYearApps
      .filter((a) => a.leaveType.category === LeaveCategory.LEAVE && !a.leaveType.isPaid)
      .reduce((s, a) => s + Number(a.deductibleUnits), 0),
  );

  const currPaid = round3(monthly.reduce((s, m) => s + m.paidDays, 0));
  const currUnpaid = round3(monthly.reduce((s, m) => s + m.unpaidDays, 0));
  const currWfh = round3(monthly.reduce((s, m) => s + m.wfhDays, 0));

  return {
    leaveYear,
    scope,
    summary: {
      totalApplications: applications.length,
      approvedApplications: statusCounts.get(LeaveApplicationStatus.APPROVED) ?? 0,
      pendingApplications: PENDING_LEAVE_STATUSES.reduce((s, st) => s + (statusCounts.get(st) ?? 0), 0),
      rejectedApplications: statusCounts.get(LeaveApplicationStatus.REJECTED) ?? 0,
      cancelledApplications: statusCounts.get(LeaveApplicationStatus.CANCELLED) ?? 0,
      paidDays: currPaid,
      unpaidDays: currUnpaid,
      wfhDays: currWfh,
      ledgerConsumed: round3(Number(ledgerConsumeAgg._sum.consumed ?? 0)),
      ledgerPendingReserved: round3(Number(ledgerConsumeAgg._sum.pendingReserved ?? 0)),
    },
    annualComparison: [
      { year: leaveYear - 1, paidDays: prevYearPaid, unpaidDays: prevYearUnpaid },
      { year: leaveYear, paidDays: currPaid, unpaidDays: currUnpaid },
    ],
    monthlyTrends: monthly,
    byLeaveType: Array.from(byLeaveTypeMap.values()).sort((a, b) => b.approvedUnits - a.approvedUnits),
    byStatus: Array.from(statusCounts.entries()).map(([status, count]) => ({ status, count })),
  };
}

export async function getPendingApprovalsReport(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof pendingApprovalsReportQuerySchema>,
) {
  const employeeWhere = buildEmployeeFilter(auth, scope, {
    departmentId: query.departmentId,
    locationId: query.locationId,
  });

  const statusFilter: LeaveApplicationStatus[] = query.status
    ? [query.status]
    : PENDING_LEAVE_STATUSES;

  const leaves = await prisma.leaveApplication.findMany({
    where: {
      organizationId: auth.organizationId,
      status: { in: statusFilter },
      ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
      employee: employeeWhere,
    },
    include: {
      employee: {
        select: {
          id: true,
          employeeId: true,
          legalName: true,
          departmentId: true,
          locationId: true,
          department: { select: { name: true, code: true } },
        },
      },
      leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
      assignments: {
        where: { status: ApprovalAssignmentStatus.PENDING },
        include: {
          assignedApprover: {
            select: {
              id: true,
              officialEmail: true,
              employeeProfile: { select: { legalName: true, employeeId: true } },
            },
          },
        },
        orderBy: { stepOrder: 'asc' },
      },
    },
  });

  const nowMs = Date.now();
  const mapped = leaves.map((l) => {
    const firstPending = l.assignments[0] ?? null;
    const submittedMs = (l.submittedAt ?? l.createdAt).getTime();
    const ageHours = round2((nowMs - submittedMs) / 3_600_000);
    const dueMs = firstPending?.dueAt ? firstPending.dueAt.getTime() : null;
    const isOverdue = dueMs !== null && dueMs < nowMs;
    const canSeeReason = canReadSensitiveForEmployee(auth, l.employee);

    return {
      leaveApplicationId: l.id,
      referenceNumber: l.referenceNumber,
      status: l.status,
      currentStep: l.currentStep,
      startDate: dateToIsoUtc(l.startDate),
      endDate: dateToIsoUtc(l.endDate),
      workingDays: Number(l.workingDays),
      deductibleUnits: Number(l.deductibleUnits),
      submittedAt: (l.submittedAt ?? l.createdAt).toISOString(),
      ageHours,
      dueAt: firstPending?.dueAt ? firstPending.dueAt.toISOString() : null,
      isOverdue,
      reason: canSeeReason ? l.reason : '[Restricted]',
      employee: {
        id: l.employee.id,
        employeeId: l.employee.employeeId,
        legalName: l.employee.legalName,
        department: l.employee.department,
      },
      leaveType: l.leaveType,
      pendingApprovers: l.assignments.map((a) => ({
        assignmentId: a.id,
        stepOrder: a.stepOrder,
        approverUserId: a.assignedApproverId,
        approverName: a.assignedApprover.employeeProfile?.legalName ?? a.assignedApprover.officialEmail,
        dueAt: a.dueAt ? a.dueAt.toISOString() : null,
      })),
    };
  });

  const filtered = query.overdueOnly ? mapped.filter((m) => m.isOverdue) : mapped;

  const dir = query.sortOrder === 'desc' ? -1 : 1;
  filtered.sort((a, b) => {
    switch (query.sortBy) {
      case 'workingDays':
        return (a.workingDays - b.workingDays) * dir;
      case 'employeeName':
        return a.employee.legalName.localeCompare(b.employee.legalName) * dir;
      case 'dueAt':
        return ((a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999')) * dir;
      case 'submittedAt':
      default:
        return a.submittedAt.localeCompare(b.submittedAt) * dir;
    }
  });

  const byApproverMap = new Map<
    string,
    { approverUserId: string; approverName: string; pendingCount: number; overdueCount: number }
  >();
  for (const item of mapped) {
    for (const ap of item.pendingApprovers) {
      let entry = byApproverMap.get(ap.approverUserId);
      if (!entry) {
        entry = {
          approverUserId: ap.approverUserId,
          approverName: ap.approverName,
          pendingCount: 0,
          overdueCount: 0,
        };
        byApproverMap.set(ap.approverUserId, entry);
      }
      entry.pendingCount += 1;
      if (item.isOverdue) entry.overdueCount += 1;
    }
  }

  const overdueCount = mapped.filter((m) => m.isOverdue).length;
  const avgAgeHours =
    mapped.length > 0 ? round2(mapped.reduce((s, m) => s + m.ageHours, 0) / mapped.length) : 0;

  const total = filtered.length;
  const startIdx = (query.page - 1) * query.limit;
  const items = filtered.slice(startIdx, startIdx + query.limit);

  return {
    scope,
    summary: {
      totalPendingCount: mapped.length,
      overdueCount,
      onTimeCount: mapped.length - overdueCount,
      avgAgeHours,
      totalPendingDays: round3(mapped.reduce((s, m) => s + m.deductibleUnits, 0)),
    },
    byApprover: Array.from(byApproverMap.values()).sort((a, b) => b.pendingCount - a.pendingCount),
    items,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function getEncashmentReport(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof encashmentReportQuerySchema>,
) {
  const { leaveYear } = await resolveOrgContext(auth.organizationId, query.year);
  const employeeWhere = buildEmployeeFilter(auth, scope, {
    departmentId: query.departmentId,
    locationId: query.locationId,
  });

  const [accounts, requests] = await Promise.all([
    prisma.leaveBalanceAccount.findMany({
      where: {
        organizationId: auth.organizationId,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        employee: employeeWhere,
      },
      include: {
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
      },
    }),
    prisma.leaveEncashmentRequest.findMany({
      where: {
        organizationId: auth.organizationId,
        leaveYear,
        ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
        ...(query.status ? { status: query.status } : {}),
        employee: employeeWhere,
      },
      include: {
        employee: {
          select: {
            id: true,
            employeeId: true,
            legalName: true,
            departmentId: true,
            locationId: true,
            department: { select: { name: true, code: true } },
          },
        },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        reviewedBy: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const byLeaveTypeMap = new Map<
    string,
    {
      leaveTypeId: string;
      code: string;
      name: string;
      displayColor: string;
      entitled: number;
      carryForward: number;
      expired: number;
      encashed: number;
      consumed: number;
      availableBalance: number;
    }
  >();

  for (const acc of accounts) {
    let entry = byLeaveTypeMap.get(acc.leaveTypeId);
    if (!entry) {
      entry = {
        leaveTypeId: acc.leaveType.id,
        code: acc.leaveType.code,
        name: acc.leaveType.name,
        displayColor: acc.leaveType.displayColor,
        entitled: 0,
        carryForward: 0,
        expired: 0,
        encashed: 0,
        consumed: 0,
        availableBalance: 0,
      };
      byLeaveTypeMap.set(acc.leaveTypeId, entry);
    }
    entry.entitled = round3(
      entry.entitled +
        Number(acc.openingBalance) +
        Number(acc.accrued) +
        Number(acc.carryForward) +
        Number(acc.adjusted),
    );
    entry.carryForward = round3(entry.carryForward + Number(acc.carryForward));
    entry.expired = round3(entry.expired + Number(acc.expired));
    entry.encashed = round3(entry.encashed + Number(acc.encashed));
    entry.consumed = round3(entry.consumed + Number(acc.consumed));
    entry.availableBalance = round3(entry.availableBalance + Number(acc.availableBalance));
  }

  const byLeaveType = Array.from(byLeaveTypeMap.values());
  const summary = {
    totalEntitled: round3(byLeaveType.reduce((s, r) => s + r.entitled, 0)),
    totalCarryForward: round3(byLeaveType.reduce((s, r) => s + r.carryForward, 0)),
    totalExpired: round3(byLeaveType.reduce((s, r) => s + r.expired, 0)),
    totalEncashedLedger: round3(byLeaveType.reduce((s, r) => s + r.encashed, 0)),
    totalAvailable: round3(byLeaveType.reduce((s, r) => s + r.availableBalance, 0)),
    pendingRequestsCount: requests.filter((r) => r.status === EncashmentStatus.PENDING).length,
    pendingRequestedDays: round3(
      requests
        .filter((r) => r.status === EncashmentStatus.PENDING)
        .reduce((s, r) => s + Number(r.daysRequested), 0),
    ),
    approvedDays: round3(
      requests
        .filter((r) => r.status === EncashmentStatus.APPROVED || r.status === EncashmentStatus.EXPORTED)
        .reduce((s, r) => s + Number(r.daysApproved ?? r.daysRequested), 0),
    ),
    exportedDays: round3(
      requests
        .filter((r) => r.status === EncashmentStatus.EXPORTED)
        .reduce((s, r) => s + Number(r.daysApproved ?? r.daysRequested), 0),
    ),
  };

  const total = requests.length;
  const startIdx = (query.page - 1) * query.limit;
  const pagedRequests = requests.slice(startIdx, startIdx + query.limit).map((r) => {
    const canSeeReason = canReadSensitiveForEmployee(auth, r.employee);
    return {
      id: r.id,
      leaveYear: r.leaveYear,
      daysRequested: Number(r.daysRequested),
      daysApproved: r.daysApproved !== null ? Number(r.daysApproved) : null,
      status: r.status,
      reason: canSeeReason ? r.reason : '[Restricted]',
      payrollBatchRef: r.payrollBatchRef,
      exportedAt: r.exportedAt,
      reviewedAt: r.reviewedAt,
      createdAt: r.createdAt,
      employee: {
        id: r.employee.id,
        employeeId: r.employee.employeeId,
        legalName: r.employee.legalName,
        department: r.employee.department,
      },
      leaveType: r.leaveType,
      reviewedByName:
        r.reviewedBy?.employeeProfile?.legalName ?? r.reviewedBy?.officialEmail ?? null,
    };
  });

  return {
    leaveYear,
    scope,
    summary,
    byLeaveType,
    items: pagedRequests,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

// --- Export Generation & Job Management ---

interface BuiltExportContent {
  title: string;
  subtitle: string;
  fileBaseName: string;
  summaryItems: Array<{ label: string; value: string }>;
  columns: ExportColumn[];
  rows: Array<Record<string, string | number | boolean | null | undefined>>;
}

async function buildExportContent(
  auth: AuthContext,
  scope: DataScope,
  reportType: ExportReportType,
  rawFilters: Record<string, unknown>,
): Promise<BuiltExportContent> {
  const year = typeof rawFilters.year === 'number' ? rawFilters.year : undefined;
  const departmentId = typeof rawFilters.departmentId === 'string' ? rawFilters.departmentId : undefined;
  const locationId = typeof rawFilters.locationId === 'string' ? rawFilters.locationId : undefined;
  const leaveTypeId = typeof rawFilters.leaveTypeId === 'string' ? rawFilters.leaveTypeId : undefined;
  const employeeId = typeof rawFilters.employeeId === 'string' ? rawFilters.employeeId : undefined;
  const search = typeof rawFilters.search === 'string' ? rawFilters.search : undefined;
  const fromDate = typeof rawFilters.fromDate === 'string' ? rawFilters.fromDate : undefined;
  const toDate = typeof rawFilters.toDate === 'string' ? rawFilters.toDate : undefined;

  switch (reportType) {
    case ExportReportType.PERSONAL_STATEMENT: {
      const data = await getPersonalStatement(auth, scope, { year, employeeId, leaveTypeId });
      return {
        title: `Personal Leave & Balance Statement (${data.leaveYear})`,
        subtitle: `${data.employee.legalName} (${data.employee.employeeId})`,
        fileBaseName: `personal-statement-${data.employee.employeeId}-${data.leaveYear}`,
        summaryItems: [
          { label: 'Total Entitled', value: `${data.summary.entitled.toFixed(2)} d` },
          { label: 'Consumed', value: `${data.summary.consumed.toFixed(2)} d` },
          { label: 'Reserved', value: `${data.summary.pendingReserved.toFixed(2)} d` },
          { label: 'Available Balance', value: `${data.summary.availableBalance.toFixed(2)} d` },
        ],
        columns: [
          { key: 'leaveTypeCode', label: 'Code', widthWeight: 0.8 },
          { key: 'leaveTypeName', label: 'Leave Type', widthWeight: 1.5 },
          { key: 'openingBalance', label: 'Opening', align: 'right', widthWeight: 0.8 },
          { key: 'accrued', label: 'Accrued', align: 'right', widthWeight: 0.8 },
          { key: 'carryForward', label: 'Carry Fwd', align: 'right', widthWeight: 0.8 },
          { key: 'adjusted', label: 'Adjusted', align: 'right', widthWeight: 0.8 },
          { key: 'pendingReserved', label: 'Reserved', align: 'right', widthWeight: 0.8 },
          { key: 'consumed', label: 'Consumed', align: 'right', widthWeight: 0.8 },
          { key: 'expired', label: 'Expired', align: 'right', widthWeight: 0.8 },
          { key: 'encashed', label: 'Encashed', align: 'right', widthWeight: 0.8 },
          { key: 'availableBalance', label: 'Available', align: 'right', widthWeight: 0.9 },
        ],
        rows: data.balances.map((b) => ({
          leaveTypeCode: b.leaveType.code,
          leaveTypeName: b.leaveType.name,
          openingBalance: b.openingBalance,
          accrued: b.accrued,
          carryForward: b.carryForward,
          adjusted: b.adjusted,
          pendingReserved: b.pendingReserved,
          consumed: b.consumed,
          expired: b.expired,
          encashed: b.encashed,
          availableBalance: b.availableBalance,
        })),
      };
    }

    case ExportReportType.TEAM_UTILIZATION: {
      const data = await getTeamUtilizationReport(auth, scope, {
        year,
        fromDate,
        toDate,
        leaveTypeId,
        search,
      });
      return {
        title: `Team Utilization Report (${data.leaveYear})`,
        subtitle: `Window ${data.window.fromDate} to ${data.window.toDate}`,
        fileBaseName: `team-utilization-${data.leaveYear}`,
        summaryItems: [
          { label: 'Team Headcount', value: String(data.summary.teamCount) },
          { label: 'Total Entitled', value: `${data.summary.totalEntitled.toFixed(2)} d` },
          { label: 'Total Consumed', value: `${data.summary.totalConsumed.toFixed(2)} d` },
          { label: 'Overlapping Dates', value: String(data.summary.overlappingDaysCount) },
        ],
        columns: [
          { key: 'employeeCode', label: 'Emp ID', widthWeight: 0.9 },
          { key: 'legalName', label: 'Employee', widthWeight: 1.5 },
          { key: 'department', label: 'Department', widthWeight: 1.1 },
          { key: 'entitled', label: 'Entitled', align: 'right', widthWeight: 0.8 },
          { key: 'consumed', label: 'Consumed', align: 'right', widthWeight: 0.8 },
          { key: 'pendingReserved', label: 'Reserved', align: 'right', widthWeight: 0.8 },
          { key: 'availableBalance', label: 'Available', align: 'right', widthWeight: 0.8 },
          { key: 'utilizationPct', label: 'Util %', align: 'right', widthWeight: 0.7 },
        ],
        rows: data.members.map((m) => ({
          employeeCode: m.employeeCode,
          legalName: m.legalName,
          department: m.department.name,
          entitled: m.entitled,
          consumed: m.consumed,
          pendingReserved: m.pendingReserved,
          availableBalance: m.availableBalance,
          utilizationPct: m.utilizationPct,
        })),
      };
    }

    case ExportReportType.DEPARTMENT_SUMMARY: {
      const data = await getDepartmentSummaryReport(auth, scope, { year, locationId, leaveTypeId });
      return {
        title: `Department Leave Summary (${data.leaveYear})`,
        subtitle: `${data.summary.departmentCount} department(s)`,
        fileBaseName: `department-summary-${data.leaveYear}`,
        summaryItems: [
          { label: 'Headcount', value: String(data.summary.headcount) },
          { label: 'Total Entitled', value: `${data.summary.entitled.toFixed(2)} d` },
          { label: 'Total Consumed', value: `${data.summary.consumed.toFixed(2)} d` },
          { label: 'Utilization', value: `${data.summary.overallUtilizationPct.toFixed(1)}%` },
        ],
        columns: [
          { key: 'departmentCode', label: 'Code', widthWeight: 0.7 },
          { key: 'departmentName', label: 'Department', widthWeight: 1.4 },
          { key: 'headcount', label: 'Staff', align: 'right', widthWeight: 0.6 },
          { key: 'entitled', label: 'Entitled', align: 'right', widthWeight: 0.8 },
          { key: 'consumed', label: 'Consumed', align: 'right', widthWeight: 0.8 },
          { key: 'pendingReserved', label: 'Reserved', align: 'right', widthWeight: 0.8 },
          { key: 'availableBalance', label: 'Available', align: 'right', widthWeight: 0.8 },
          { key: 'paidDays', label: 'Paid', align: 'right', widthWeight: 0.7 },
          { key: 'unpaidDays', label: 'Unpaid', align: 'right', widthWeight: 0.7 },
          { key: 'wfhDays', label: 'WFH', align: 'right', widthWeight: 0.7 },
          { key: 'utilizationPct', label: 'Util %', align: 'right', widthWeight: 0.7 },
        ],
        rows: data.departments.map((d) => ({
          departmentCode: d.departmentCode,
          departmentName: d.departmentName,
          headcount: d.headcount,
          entitled: d.entitled,
          consumed: d.consumed,
          pendingReserved: d.pendingReserved,
          availableBalance: d.availableBalance,
          paidDays: d.paidDays,
          unpaidDays: d.unpaidDays,
          wfhDays: d.wfhDays,
          utilizationPct: d.utilizationPct,
        })),
      };
    }

    case ExportReportType.ABSENCE_TRENDS: {
      const data = await getAbsenceTrendsReport(auth, scope, {
        year,
        departmentId,
        locationId,
        leaveTypeId,
      });
      return {
        title: `Monthly Absence Trends (${data.leaveYear})`,
        subtitle: `Paid, Unpaid & WFH Breakdown`,
        fileBaseName: `absence-trends-${data.leaveYear}`,
        summaryItems: [
          { label: 'Paid Leave Days', value: `${data.summary.paidDays.toFixed(2)} d` },
          { label: 'Unpaid Leave Days', value: `${data.summary.unpaidDays.toFixed(2)} d` },
          { label: 'WFH Days', value: `${data.summary.wfhDays.toFixed(2)} d` },
          { label: 'Total Requests', value: String(data.summary.totalApplications) },
        ],
        columns: [
          { key: 'label', label: 'Month', widthWeight: 0.9 },
          { key: 'paidDays', label: 'Paid Days', align: 'right', widthWeight: 0.9 },
          { key: 'unpaidDays', label: 'Unpaid Days', align: 'right', widthWeight: 0.9 },
          { key: 'wfhDays', label: 'WFH Days', align: 'right', widthWeight: 0.9 },
          { key: 'approvedCount', label: 'Approved', align: 'right', widthWeight: 0.8 },
          { key: 'pendingCount', label: 'Pending', align: 'right', widthWeight: 0.8 },
          { key: 'rejectedCount', label: 'Rejected', align: 'right', widthWeight: 0.8 },
          { key: 'cancelledCount', label: 'Cancelled', align: 'right', widthWeight: 0.8 },
        ],
        rows: data.monthlyTrends,
      };
    }

    case ExportReportType.PENDING_APPROVALS: {
      const data = await getPendingApprovalsReport(auth, scope, {
        departmentId,
        locationId,
        leaveTypeId,
        overdueOnly: Boolean(rawFilters.overdueOnly),
        page: 1,
        limit: 100,
        sortBy: 'submittedAt',
        sortOrder: 'asc',
      });
      return {
        title: 'Pending Approvals & SLA Report',
        subtitle: `${data.summary.totalPendingCount} pending request(s), ${data.summary.overdueCount} overdue`,
        fileBaseName: 'pending-approvals-sla',
        summaryItems: [
          { label: 'Pending Requests', value: String(data.summary.totalPendingCount) },
          { label: 'Overdue SLA', value: String(data.summary.overdueCount) },
          { label: 'Avg Age (hrs)', value: String(data.summary.avgAgeHours) },
          { label: 'Pending Days', value: `${data.summary.totalPendingDays.toFixed(2)} d` },
        ],
        columns: [
          { key: 'referenceNumber', label: 'Ref #', widthWeight: 1.0 },
          { key: 'employeeCode', label: 'Emp ID', widthWeight: 0.8 },
          { key: 'employeeName', label: 'Employee', widthWeight: 1.3 },
          { key: 'leaveTypeCode', label: 'Type', widthWeight: 0.7 },
          { key: 'startDate', label: 'Start', widthWeight: 0.9 },
          { key: 'endDate', label: 'End', widthWeight: 0.9 },
          { key: 'deductibleUnits', label: 'Days', align: 'right', widthWeight: 0.6 },
          { key: 'approvers', label: 'Pending Approver', widthWeight: 1.3 },
          { key: 'ageHours', label: 'Age (h)', align: 'right', widthWeight: 0.7 },
          { key: 'isOverdue', label: 'Overdue', widthWeight: 0.6 },
        ],
        rows: data.items.map((item) => ({
          referenceNumber: item.referenceNumber,
          employeeCode: item.employee.employeeId,
          employeeName: item.employee.legalName,
          leaveTypeCode: item.leaveType.code,
          startDate: item.startDate,
          endDate: item.endDate,
          deductibleUnits: item.deductibleUnits,
          approvers: item.pendingApprovers.map((a) => a.approverName).join('; '),
          ageHours: item.ageHours,
          isOverdue: item.isOverdue ? 'YES' : 'NO',
        })),
      };
    }

    case ExportReportType.ENCASHMENT: {
      const data = await getEncashmentReport(auth, scope, {
        year,
        departmentId,
        locationId,
        leaveTypeId,
        status: rawFilters.status as EncashmentStatus | undefined,
        page: 1,
        limit: 100,
      });
      return {
        title: `Entitlement, Carry-Forward, Expiry & Encashment (${data.leaveYear})`,
        subtitle: 'Ledger-reconciled encashment & carry-forward report',
        fileBaseName: `encashment-summary-${data.leaveYear}`,
        summaryItems: [
          { label: 'Total Entitled', value: `${data.summary.totalEntitled.toFixed(2)} d` },
          { label: 'Carry Forward', value: `${data.summary.totalCarryForward.toFixed(2)} d` },
          { label: 'Expired', value: `${data.summary.totalExpired.toFixed(2)} d` },
          { label: 'Encashed (Ledger)', value: `${data.summary.totalEncashedLedger.toFixed(2)} d` },
        ],
        columns: [
          { key: 'employeeCode', label: 'Emp ID', widthWeight: 0.8 },
          { key: 'employeeName', label: 'Employee', widthWeight: 1.4 },
          { key: 'department', label: 'Department', widthWeight: 1.1 },
          { key: 'leaveTypeCode', label: 'Type', widthWeight: 0.7 },
          { key: 'daysRequested', label: 'Requested', align: 'right', widthWeight: 0.8 },
          { key: 'daysApproved', label: 'Approved', align: 'right', widthWeight: 0.8 },
          { key: 'status', label: 'Status', widthWeight: 0.9 },
          { key: 'payrollBatchRef', label: 'Batch Ref', widthWeight: 1.1 },
        ],
        rows: data.items.map((r) => ({
          employeeCode: r.employee.employeeId,
          employeeName: r.employee.legalName,
          department: r.employee.department.name,
          leaveTypeCode: r.leaveType.code,
          daysRequested: r.daysRequested,
          daysApproved: r.daysApproved ?? 0,
          status: r.status,
          payrollBatchRef: r.payrollBatchRef ?? '—',
        })),
      };
    }

    case ExportReportType.UTILIZATION:
    default: {
      const data = await getUtilizationReport(auth, scope, {
        year,
        departmentId,
        locationId,
        leaveTypeId,
        employeeId,
        search,
        page: 1,
        limit: 100,
        sortBy: 'employeeName',
        sortOrder: 'asc',
      });
      return {
        title: `Leave Balance & Utilization Report (${data.leaveYear})`,
        subtitle: `${data.summary.employeeCount} employee(s)  •  Reconciled: ${data.summary.reconciled ? 'Yes' : 'No'}`,
        fileBaseName: `leave-utilization-${data.leaveYear}`,
        summaryItems: [
          { label: 'Total Entitled', value: `${data.summary.totalEntitled.toFixed(2)} d` },
          { label: 'Consumed', value: `${data.summary.totalConsumed.toFixed(2)} d` },
          { label: 'Pending Reserved', value: `${data.summary.totalPendingReserved.toFixed(2)} d` },
          { label: 'Available Balance', value: `${data.summary.totalAvailable.toFixed(2)} d` },
        ],
        columns: [
          { key: 'employeeCode', label: 'Emp ID', widthWeight: 0.8 },
          { key: 'employeeName', label: 'Employee', widthWeight: 1.3 },
          { key: 'department', label: 'Dept', widthWeight: 0.8 },
          { key: 'leaveTypeCode', label: 'Type', widthWeight: 0.7 },
          { key: 'openingBalance', label: 'Open', align: 'right', widthWeight: 0.6 },
          { key: 'accrued', label: 'Accr', align: 'right', widthWeight: 0.6 },
          { key: 'carryForward', label: 'CF', align: 'right', widthWeight: 0.6 },
          { key: 'adjusted', label: 'Adj', align: 'right', widthWeight: 0.6 },
          { key: 'pendingReserved', label: 'Resv', align: 'right', widthWeight: 0.6 },
          { key: 'consumed', label: 'Used', align: 'right', widthWeight: 0.6 },
          { key: 'availableBalance', label: 'Avail', align: 'right', widthWeight: 0.7 },
          { key: 'utilizationPct', label: 'Util%', align: 'right', widthWeight: 0.6 },
        ],
        rows: data.items.map((r) => ({
          employeeCode: r.employee.employeeId,
          employeeName: r.employee.legalName,
          department: r.employee.department.code,
          leaveTypeCode: r.leaveType.code,
          openingBalance: r.openingBalance,
          accrued: r.accrued,
          carryForward: r.carryForward,
          adjusted: r.adjusted,
          pendingReserved: r.pendingReserved,
          consumed: r.consumed,
          availableBalance: r.availableBalance,
          utilizationPct: r.utilizationPct,
        })),
      };
    }
  }
}

async function resolveUserAuthContextForWorker(
  organizationId: string,
  userId: string,
): Promise<{ auth: AuthContext; scope: DataScope }> {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
    include: {
      employeeProfile: { select: { id: true, departmentId: true, locationId: true } },
      userRoles: {
        include: {
          role: {
            include: { rolePermissions: { include: { permission: true } } },
          },
        },
      },
    },
  });
  if (!user) throw new NotFoundError('Export creator user not found');

  const SCOPE_RANK: Record<DataScope, number> = {
    SELF: 1,
    TEAM: 2,
    DEPARTMENT: 3,
    LOCATION: 4,
    ORGANIZATION: 5,
  };
  const permissions: Record<string, DataScope> = {};
  const roles: string[] = [];
  for (const ur of user.userRoles) {
    roles.push(ur.role.code);
    for (const rp of ur.role.rolePermissions) {
      const s = ur.scopeOverride ?? rp.scope;
      if (!permissions[rp.permission.code] || SCOPE_RANK[s] > SCOPE_RANK[permissions[rp.permission.code]!]) {
        permissions[rp.permission.code] = s;
      }
    }
  }

  const scope = permissions[PERMISSIONS.REPORT_READ];
  if (!scope) {
    throw new ForbiddenError('User no longer holds report:read permission');
  }

  return {
    auth: {
      userId: user.id,
      organizationId: user.organizationId,
      sessionId: 'worker-export',
      employeeProfileId: user.employeeProfile?.id ?? null,
      departmentId: user.employeeProfile?.departmentId ?? null,
      locationId: user.employeeProfile?.locationId ?? null,
      roles,
      permissions,
    },
    scope,
  };
}

export async function processExportJobById(
  exportJobId: string,
  inlineContext?: { auth: AuthContext; scope: DataScope },
) {
  const job = await prisma.exportJob.findUnique({ where: { id: exportJobId } });
  if (!job) throw new NotFoundError('Export job not found');

  await prisma.exportJob.update({
    where: { id: job.id },
    data: { status: ExportJobStatus.PROCESSING },
  });

  try {
    const ctx =
      inlineContext ?? (await resolveUserAuthContextForWorker(job.organizationId, job.createdById));

    const org = await prisma.organization.findFirst({
      where: { id: job.organizationId },
      select: { name: true },
    });
    const creator = await prisma.user.findFirst({
      where: { id: job.createdById },
      select: {
        officialEmail: true,
        employeeProfile: { select: { legalName: true } },
      },
    });

    const content = await buildExportContent(
      ctx.auth,
      ctx.scope,
      job.reportType,
      (job.filtersJson as Record<string, unknown>) ?? {},
    );

    const ext = job.format === ExportFormat.PDF ? 'pdf' : 'csv';
    const mimeType = job.format === ExportFormat.PDF ? 'application/pdf' : 'text/csv; charset=utf-8';
    const fileName = `${content.fileBaseName}.${ext}`;

    let buffer: Buffer;
    if (job.format === ExportFormat.PDF) {
      buffer = await buildReportPdf({
        title: content.title,
        subtitle: content.subtitle,
        organizationName: org?.name ?? 'Organization',
        generatedBy: creator?.employeeProfile?.legalName ?? creator?.officialEmail ?? 'User',
        scope: ctx.scope,
        summaryItems: content.summaryItems,
        columns: content.columns,
        rows: content.rows,
      });
    } else {
      const csv = buildReportCsv(content.columns, content.rows);
      buffer = Buffer.from(csv, 'utf8');
    }

    const stored = await savePrivateExport(job.organizationId, job.id, fileName, buffer, mimeType);

    const completed = await prisma.exportJob.update({
      where: { id: job.id },
      data: {
        status: ExportJobStatus.COMPLETED,
        fileName: stored.safeFileName,
        mimeType,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey,
        rowCount: content.rows.length,
        completedAt: new Date(),
        errorMessage: null,
      },
    });

    return completed;
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 480) : 'Export generation failed';
    await prisma.exportJob.update({
      where: { id: job.id },
      data: {
        status: ExportJobStatus.FAILED,
        errorMessage: message,
      },
    });
    throw err;
  }
}

export async function createExportJob(
  auth: AuthContext,
  scope: DataScope,
  input: z.infer<typeof createExportBodySchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const filters = input.filters ?? {};
  if (filters.employeeId) {
    await assertEmployeeInScope(auth, scope, filters.employeeId);
  }

  const created = await prisma.$transaction(async (tx) => {
    const job = await tx.exportJob.create({
      data: {
        organizationId: auth.organizationId,
        reportType: input.reportType as ExportReportType,
        format: input.format as ExportFormat,
        scope,
        filtersJson: filters as Prisma.InputJsonValue,
        status: ExportJobStatus.PENDING,
        createdById: auth.userId,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'REPORT_EXPORT_REQUESTED',
      entityType: 'export_job',
      entityId: job.id,
      newValues: {
        reportType: job.reportType,
        format: job.format,
        scope,
        async: input.async,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return job;
  });

  if (input.async && env.NODE_ENV !== 'test' && isReportExportQueueReady()) {
    const enqueued = await enqueueReportExportJob(created.id);
    if (enqueued) {
      return {
        job: created,
        downloadUrl: `/api/v1/reports/exports/${created.id}/download`,
      };
    }
  }

  const completed = await processExportJobById(created.id, { auth, scope });
  return {
    job: completed,
    downloadUrl: `/api/v1/reports/exports/${completed.id}/download`,
  };
}

export async function listExportJobs(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listExportsQuerySchema>,
) {
  const where: Prisma.ExportJobWhereInput = {
    organizationId: auth.organizationId,
    ...(scope === DataScope.ORGANIZATION ? {} : { createdById: auth.userId }),
    ...(query.reportType ? { reportType: query.reportType as ExportReportType } : {}),
    ...(query.format ? { format: query.format as ExportFormat } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.exportJob.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      include: {
        createdBy: {
          select: {
            id: true,
            officialEmail: true,
            employeeProfile: { select: { legalName: true, employeeId: true } },
          },
        },
      },
    }),
    prisma.exportJob.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
}

export async function getExportJobDetail(
  auth: AuthContext,
  scope: DataScope,
  jobId: string,
) {
  const job = await prisma.exportJob.findFirst({
    where: { id: jobId, organizationId: auth.organizationId },
    include: {
      createdBy: {
        select: {
          id: true,
          officialEmail: true,
          employeeProfile: { select: { legalName: true, employeeId: true } },
        },
      },
    },
  });
  if (!job) throw new NotFoundError('Export job not found');
  if (scope !== DataScope.ORGANIZATION && job.createdById !== auth.userId) {
    throw new ForbiddenError('You do not have permission to access this export job');
  }
  return job;
}

export async function downloadExportJobFile(
  auth: AuthContext,
  scope: DataScope,
  jobId: string,
  delivery: 'stream' | 'signed-url' = 'stream',
) {
  const job = await getExportJobDetail(auth, scope, jobId);
  if (job.status !== ExportJobStatus.COMPLETED || !job.storageKey) {
    throw new BusinessRuleError(`Export job is not ready for download (status: ${job.status})`);
  }
  const fileName = job.fileName ?? `report-${job.id}.${job.format.toLowerCase()}`;
  const mimeType =
    job.mimeType ?? (job.format === ExportFormat.PDF ? 'application/pdf' : 'text/csv; charset=utf-8');

  if (delivery === 'signed-url' && env.STORAGE_DRIVER === 's3') {
    const signed = await generatePrivateSignedUrl(job.storageKey, fileName, mimeType);
    return {
      mode: 'signed-url' as const,
      fileName,
      mimeType,
      signedUrl: signed.signedUrl,
      expiresInSeconds: signed.expiresInSeconds,
    };
  }

  const buffer = await readPrivateExport(job.storageKey);
  return {
    mode: 'stream' as const,
    buffer,
    fileName,
    mimeType,
  };
}
