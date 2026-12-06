import { DataScope, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { assertEmployeeInScope, buildEmployeeScopeFilter } from '../../utils/scope.js';
import { resolveEffectivePolicyVersion } from '../policies/policies.resolver.js';
import { runAccrualJob } from '../../engines/balance-ledger/index.js';
import { computeLeaveYearBounds, getTodayIsoInTimezone } from '../../engines/leave-calculation/index.js';
import type { LeaveYearType } from '@elms/shared';
import type { listLedgerQuerySchema, triggerAccrualJobSchema } from './balances.schema.js';

export async function getBalancesForEmployee(
  auth: AuthContext,
  scope: DataScope,
  targetEmployeeId: string,
  requestedYear?: number,
) {
  const employee = await assertEmployeeInScope(auth, scope, targetEmployeeId);
  const todayIso = getTodayIsoInTimezone(employee.timezone || 'UTC');
  const todayDate = new Date(`${todayIso}T00:00:00.000Z`);

  // Resolve employee's active leave policy version
  const policyAssignment = await prisma.employeeLeavePolicy.findFirst({
    where: {
      organizationId: auth.organizationId,
      employeeId: employee.id,
      effectiveFrom: { lte: todayDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });

  const effectivePolicyId = policyAssignment?.policyId ?? employee.leavePolicyId;
  const policy = effectivePolicyId
    ? await prisma.leavePolicy.findFirst({
        where: { id: effectivePolicyId, organizationId: auth.organizationId, deletedAt: null },
        include: {
          versions: {
            include: {
              leaveTypes: {
                include: {
                  leaveType: true,
                  accrualRule: true,
                  carryForwardRule: true,
                  encashmentRule: true,
                },
              },
            },
          },
        },
      })
    : null;

  const activeVersion = policy ? resolveEffectivePolicyVersion(policy.versions, todayDate, false) : null;
  const leaveYear =
    requestedYear ??
    (activeVersion
      ? computeLeaveYearBounds(
          todayIso,
          activeVersion.leaveYearType as LeaveYearType,
          activeVersion.leaveYearStartMonth,
        ).leaveYear
      : Number(todayIso.slice(0, 4)));

  const accounts = await prisma.leaveBalanceAccount.findMany({
    where: {
      organizationId: auth.organizationId,
      employeeId: employee.id,
      leaveYear,
    },
    include: {
      leaveType: {
        select: {
          id: true,
          code: true,
          name: true,
          displayColor: true,
          category: true,
          isPaid: true,
          allowHalfDay: true,
          allowHourly: true,
          allowNegativeBalance: true,
          allowBackdated: true,
          attachmentRequired: true,
          attachmentThresholdDays: true,
        },
      },
    },
    orderBy: { leaveType: { name: 'asc' } },
  });

  const accountByLeaveTypeId = new Map(accounts.map((a) => [a.leaveTypeId, a]));

  // Merge configured policy leave types so employees also see types with 0 balance (e.g. UNPAID or new policy types)
  const items: Array<{
    leaveTypeId: string;
    leaveYear: number;
    openingBalance: number;
    accrued: number;
    carryForward: number;
    adjusted: number;
    pendingReserved: number;
    consumed: number;
    expired: number;
    encashed: number;
    availableBalance: number;
    leaveType: {
      id: string;
      code: string;
      name: string;
      displayColor: string;
      category: string;
      isPaid: boolean;
      allowHalfDay: boolean;
      allowHourly: boolean;
      allowNegativeBalance: boolean;
      allowBackdated: boolean;
      attachmentRequired: boolean;
      attachmentThresholdDays: number | null;
    };
    policyRule: {
      annualEntitlement: number;
      minDuration: number;
      maxDuration: number | null;
      advanceNoticeDays: number;
      probationEligible: boolean;
      maxNegativeBalance: number;
      sandwichRuleJson: unknown;
      pendingStrategy: string;
      accrualFrequency: string | null;
    } | null;
  }> = [];

  const seenLeaveTypes = new Set<string>();

  if (activeVersion) {
    for (const plt of activeVersion.leaveTypes) {
      if (!plt.leaveType.isActive) continue;
      seenLeaveTypes.add(plt.leaveTypeId);
      const acc = accountByLeaveTypeId.get(plt.leaveTypeId);
      items.push({
        leaveTypeId: plt.leaveTypeId,
        leaveYear,
        openingBalance: Number(acc?.openingBalance ?? 0),
        accrued: Number(acc?.accrued ?? 0),
        carryForward: Number(acc?.carryForward ?? 0),
        adjusted: Number(acc?.adjusted ?? 0),
        pendingReserved: Number(acc?.pendingReserved ?? 0),
        consumed: Number(acc?.consumed ?? 0),
        expired: Number(acc?.expired ?? 0),
        encashed: Number(acc?.encashed ?? 0),
        availableBalance: Number(acc?.availableBalance ?? 0),
        leaveType: plt.leaveType,
        policyRule: {
          annualEntitlement: Number(plt.annualEntitlement),
          minDuration: Number(plt.minDuration),
          maxDuration: plt.maxDuration !== null ? Number(plt.maxDuration) : null,
          advanceNoticeDays: plt.advanceNoticeDays,
          probationEligible: plt.probationEligible,
          maxNegativeBalance: Number(plt.maxNegativeBalance),
          sandwichRuleJson: plt.sandwichRuleJson,
          pendingStrategy: activeVersion.pendingStrategy,
          accrualFrequency: plt.accrualRule?.frequency ?? null,
        },
      });
    }
  }

  for (const acc of accounts) {
    if (seenLeaveTypes.has(acc.leaveTypeId)) continue;
    items.push({
      leaveTypeId: acc.leaveTypeId,
      leaveYear,
      openingBalance: Number(acc.openingBalance),
      accrued: Number(acc.accrued),
      carryForward: Number(acc.carryForward),
      adjusted: Number(acc.adjusted),
      pendingReserved: Number(acc.pendingReserved),
      consumed: Number(acc.consumed),
      expired: Number(acc.expired),
      encashed: Number(acc.encashed),
      availableBalance: Number(acc.availableBalance),
      leaveType: acc.leaveType,
      policyRule: null,
    });
  }

  return {
    employeeId: employee.id,
    employeeCode: employee.employeeId,
    legalName: employee.legalName,
    employmentStatus: employee.employmentStatus,
    timezone: employee.timezone,
    leaveYear,
    policyName: policy?.name ?? null,
    policyVersionNumber: activeVersion?.versionNumber ?? null,
    balances: items,
  };
}

export async function getMyBalances(auth: AuthContext, scope: DataScope, requestedYear?: number) {
  if (!auth.employeeProfileId) {
    throw new BusinessRuleError('Authenticated user does not have an employee profile');
  }
  return getBalancesForEmployee(auth, scope, auth.employeeProfileId, requestedYear);
}

export async function listLedgerTransactions(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listLedgerQuerySchema>,
) {
  const scopeFilter = buildEmployeeScopeFilter(auth, scope);
  const where: Prisma.LeaveBalanceTransactionWhereInput = {
    organizationId: auth.organizationId,
    employee: scopeFilter,
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...(query.txType ? { txType: query.txType } : {}),
    ...(query.leaveYear ? { balanceAccount: { leaveYear: query.leaveYear } } : {}),
    ...(query.search
      ? {
          OR: [
            { reason: { contains: query.search, mode: 'insensitive' } },
            { employee: { legalName: { contains: query.search, mode: 'insensitive' } } },
            { employee: { employeeId: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    prisma.leaveBalanceTransaction.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: query.sortOrder },
      include: {
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        employee: { select: { id: true, employeeId: true, legalName: true } },
        leaveApplication: { select: { id: true, referenceNumber: true, status: true } },
        balanceAccount: { select: { leaveYear: true } },
        actor: { select: { id: true, officialEmail: true } },
      },
    }),
    prisma.leaveBalanceTransaction.count({ where }),
  ]);

  return {
    items: items.map((tx) => ({
      ...tx,
      amount: Number(tx.amount),
      balanceAfter: Number(tx.balanceAfter),
    })),
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function triggerManualAccrualJob(
  auth: AuthContext,
  input: z.infer<typeof triggerAccrualJobSchema>,
  meta: { requestId?: string },
) {
  return runAccrualJob({
    organizationId: auth.organizationId,
    actorId: auth.userId,
    asOfDate: input.asOfDate,
    periodOverride: input.periodOverride,
    requestId: meta.requestId,
  });
}
