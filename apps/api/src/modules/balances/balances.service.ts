import {
  DataScope,
  EncashmentStatus,
  LeaveAdjustmentType,
  LedgerTxType,
  Prisma,
} from '@prisma/client';
import type { z } from 'zod';
import {
  ERROR_CODES,
  NOTIFICATION_EVENTS,
  PERMISSIONS,
  type LeaveYearType,
} from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { assertEmployeeInScope, buildEmployeeScopeFilter } from '../../utils/scope.js';
import { resolveEffectivePolicyVersion } from '../policies/policies.resolver.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  ensureAndLockBalanceAccount,
  postLedgerTransaction,
  runAccrualJob,
  runCarryForwardExpiryJob,
  runYearEndCarryForwardJob,
} from '../../engines/balance-ledger/index.js';
import { computeLeaveYearBounds, getTodayIsoInTimezone } from '../../engines/leave-calculation/index.js';
import { dispatchNotification } from '../../engines/notification-engine/index.js';
import type {
  approveEncashmentSchema,
  createBalanceAdjustmentSchema,
  createEncashmentSchema,
  exportEncashmentsQuerySchema,
  listAdjustmentsQuerySchema,
  listEncashmentsQuerySchema,
  listLedgerQuerySchema,
  rejectEncashmentSchema,
  triggerAccrualJobSchema,
  triggerExpiryJobSchema,
  triggerYearEndJobSchema,
} from './balances.schema.js';

export async function getBalancesForEmployee(
  auth: AuthContext,
  scope: DataScope,
  targetEmployeeId: string,
  requestedYear?: number,
) {
  const employee = await assertEmployeeInScope(auth, scope, targetEmployeeId);
  const todayIso = getTodayIsoInTimezone(employee.timezone || 'UTC');
  const todayDate = new Date(`${todayIso}T00:00:00.000Z`);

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
      encashmentEnabled: boolean;
      encashmentMinRetain: number;
      encashmentMaxDays: number;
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
          encashmentEnabled: Boolean(plt.encashmentRule?.enabled),
          encashmentMinRetain: Number(plt.encashmentRule?.minBalanceToRetain ?? 0),
          encashmentMaxDays: Number(plt.encashmentRule?.maxEncashmentDays ?? 0),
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

export async function listBalanceAdjustments(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listAdjustmentsQuerySchema>,
) {
  const scopeFilter = buildEmployeeScopeFilter(auth, scope);
  const where: Prisma.LeaveAdjustmentWhereInput = {
    organizationId: auth.organizationId,
    employee: scopeFilter,
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...(query.leaveTypeId ? { leaveTypeId: query.leaveTypeId } : {}),
    ...(query.leaveYear ? { leaveYear: query.leaveYear } : {}),
    ...(query.adjustmentType ? { adjustmentType: query.adjustmentType } : {}),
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
    prisma.leaveAdjustment.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: query.sortOrder },
      include: {
        employee: { select: { id: true, employeeId: true, legalName: true } },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        ledgerTx: { select: { id: true, txType: true, amount: true, balanceAfter: true, idempotencyKey: true } },
        actor: { select: { id: true, officialEmail: true } },
      },
    }),
    prisma.leaveAdjustment.count({ where }),
  ]);

  return {
    items: items.map((adj) => ({
      ...adj,
      amount: Number(adj.amount),
      ledgerTx: {
        ...adj.ledgerTx,
        amount: Number(adj.ledgerTx.amount),
        balanceAfter: Number(adj.ledgerTx.balanceAfter),
      },
    })),
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function createBalanceAdjustment(
  auth: AuthContext,
  input: z.infer<typeof createBalanceAdjustmentSchema>,
  idempotencyKey: string,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const employee = await prisma.employeeProfile.findFirst({
    where: { id: input.employeeId, organizationId: auth.organizationId, deletedAt: null },
    include: { user: { select: { id: true, officialEmail: true } } },
  });
  if (!employee) throw new NotFoundError('Employee not found');

  const leaveType = await prisma.leaveType.findFirst({
    where: { id: input.leaveTypeId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!leaveType) throw new NotFoundError('Leave type not found');

  // Check negative balance limit from active policy if DEBIT
  let maxNegativeBalance = 0;
  if (input.adjustmentType === LeaveAdjustmentType.DEBIT) {
    const todayDate = new Date(`${getTodayIsoInTimezone(employee.timezone || 'UTC')}T00:00:00.000Z`);
    const policyAssignment = await prisma.employeeLeavePolicy.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        effectiveFrom: { lte: todayDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    const policyId = policyAssignment?.policyId ?? employee.leavePolicyId;
    if (policyId) {
      const policy = await prisma.leavePolicy.findFirst({
        where: { id: policyId, organizationId: auth.organizationId, deletedAt: null },
        include: { versions: { include: { leaveTypes: true } } },
      });
      const version = policy ? resolveEffectivePolicyVersion(policy.versions, todayDate, false) : null;
      const plt = version?.leaveTypes.find((x) => x.leaveTypeId === leaveType.id);
      if (plt && leaveType.allowNegativeBalance) {
        maxNegativeBalance = Number(plt.maxNegativeBalance);
      }
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    const existingLedger = await tx.leaveBalanceTransaction.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: auth.organizationId,
          idempotencyKey: `adj:${idempotencyKey}`,
        },
      },
    });
    if (existingLedger) {
      const existingAdj = await tx.leaveAdjustment.findFirst({
        where: { organizationId: auth.organizationId, ledgerTxId: existingLedger.id },
        include: {
          employee: { select: { id: true, employeeId: true, legalName: true } },
          leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
          ledgerTx: true,
        },
      });
      if (existingAdj) {
        return { adjustment: existingAdj, replayed: true };
      }
    }

    let signedAmount = 0;
    let ledgerRes: Awaited<ReturnType<typeof postLedgerTransaction>>;

    if (input.adjustmentType === LeaveAdjustmentType.REVERSAL) {
      const targetTx = await tx.leaveBalanceTransaction.findFirst({
        where: { id: input.reversedTransactionId!, organizationId: auth.organizationId },
        include: { balanceAccount: { select: { leaveYear: true } } },
      });
      if (!targetTx) {
        throw new NotFoundError('Target ledger transaction to reverse not found');
      }
      if (targetTx.employeeId !== employee.id || targetTx.leaveTypeId !== leaveType.id) {
        throw new BusinessRuleError('Target transaction does not match specified employee and leave type');
      }

      signedAmount = Number(targetTx.amount);
      ledgerRes = await postLedgerTransaction(tx, {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        leaveYear: targetTx.balanceAccount.leaveYear,
        txType: LedgerTxType.REVERSAL,
        amount: signedAmount,
        reversedTransactionId: targetTx.id,
        idempotencyKey: `adj:${idempotencyKey}`,
        reason: input.reason,
        actorId: auth.userId,
      });
    } else {
      const rawAmount = Number(input.amount ?? 0);
      signedAmount = input.adjustmentType === LeaveAdjustmentType.DEBIT ? -rawAmount : rawAmount;
      ledgerRes = await postLedgerTransaction(tx, {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        leaveYear: input.leaveYear,
        txType: LedgerTxType.ADJUSTMENT,
        amount: signedAmount,
        idempotencyKey: `adj:${idempotencyKey}`,
        reason: input.reason,
        actorId: auth.userId,
        maxNegativeBalance,
      });
    }

    const adjustment = await tx.leaveAdjustment.create({
      data: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        leaveYear: input.leaveYear,
        adjustmentType: input.adjustmentType,
        amount: signedAmount,
        reason: input.reason,
        ledgerTxId: ledgerRes.transaction.id,
        reversedTransactionId: input.reversedTransactionId ?? null,
        actorId: auth.userId,
      },
      include: {
        employee: { select: { id: true, employeeId: true, legalName: true } },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        ledgerTx: true,
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action:
        input.adjustmentType === LeaveAdjustmentType.REVERSAL
          ? 'BALANCE_TRANSACTION_REVERSED'
          : 'BALANCE_ADJUSTED',
      entityType: 'leave_adjustment',
      entityId: adjustment.id,
      newValues: {
        employeeId: employee.id,
        leaveTypeCode: leaveType.code,
        leaveYear: input.leaveYear,
        adjustmentType: input.adjustmentType,
        amount: signedAmount,
        ledgerTxId: ledgerRes.transaction.id,
        balanceAfter: Number(ledgerRes.transaction.balanceAfter),
      },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { adjustment, replayed: false };
  });

  if (!result.replayed) {
    await dispatchNotification({
      organizationId: auth.organizationId,
      eventKey: NOTIFICATION_EVENTS.BALANCE_ADJUSTED,
      dedupeKey: `balance-adjusted:${result.adjustment.id}`,
      recipient: {
        userId: employee.user.id,
        email: employee.user.officialEmail,
        name: employee.legalName,
      },
      variables: {
        leaveTypeName: leaveType.name,
        leaveYear: input.leaveYear,
        adjustmentType: input.adjustmentType,
        amount: Number(result.adjustment.amount),
        reason: input.reason,
      },
      entityType: 'leave_adjustment',
      entityId: result.adjustment.id,
    });
  }

  return {
    ...result.adjustment,
    amount: Number(result.adjustment.amount),
    ledgerTx: {
      ...result.adjustment.ledgerTx,
      amount: Number(result.adjustment.ledgerTx.amount),
      balanceAfter: Number(result.adjustment.ledgerTx.balanceAfter),
    },
    replayed: result.replayed,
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

export async function triggerYearEndJob(
  auth: AuthContext,
  input: z.infer<typeof triggerYearEndJobSchema>,
  meta: { requestId?: string },
) {
  return runYearEndCarryForwardJob({
    organizationId: auth.organizationId,
    actorId: auth.userId,
    fromLeaveYear: input.fromLeaveYear,
    mode: input.mode,
    requestId: meta.requestId,
  });
}

export async function triggerExpiryJob(
  auth: AuthContext,
  input: z.infer<typeof triggerExpiryJobSchema>,
  meta: { requestId?: string },
) {
  return runCarryForwardExpiryJob({
    organizationId: auth.organizationId,
    actorId: auth.userId,
    leaveYear: input.leaveYear,
    asOfDate: input.asOfDate,
    mode: input.mode,
    requestId: meta.requestId,
  });
}

async function resolveEncashmentPolicyRule(
  organizationId: string,
  employeeId: string,
  fallbackLeavePolicyId: string | null,
  leaveTypeId: string,
  timezone: string,
) {
  const todayDate = new Date(`${getTodayIsoInTimezone(timezone || 'UTC')}T00:00:00.000Z`);
  const assignment = await prisma.employeeLeavePolicy.findFirst({
    where: {
      organizationId,
      employeeId,
      effectiveFrom: { lte: todayDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }],
    },
    orderBy: { effectiveFrom: 'desc' },
  });
  const policyId = assignment?.policyId ?? fallbackLeavePolicyId;
  if (!policyId) return null;

  const policy = await prisma.leavePolicy.findFirst({
    where: { id: policyId, organizationId, deletedAt: null },
    include: {
      versions: {
        include: {
          leaveTypes: { include: { encashmentRule: true } },
        },
      },
    },
  });
  const version = policy ? resolveEffectivePolicyVersion(policy.versions, todayDate, false) : null;
  const plt = version?.leaveTypes.find((x) => x.leaveTypeId === leaveTypeId);
  return plt?.encashmentRule ?? null;
}

export async function listEncashmentRequests(
  auth: AuthContext,
  scope: DataScope,
  query: z.infer<typeof listEncashmentsQuerySchema>,
) {
  const scopeFilter = buildEmployeeScopeFilter(auth, scope);
  const where: Prisma.LeaveEncashmentRequestWhereInput = {
    organizationId: auth.organizationId,
    employee: scopeFilter,
    ...(query.employeeId ? { employeeId: query.employeeId } : {}),
    ...(query.leaveYear ? { leaveYear: query.leaveYear } : {}),
    ...(query.status ? { status: query.status } : {}),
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
    prisma.leaveEncashmentRequest.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: query.sortOrder },
      include: {
        employee: {
          select: {
            id: true,
            employeeId: true,
            legalName: true,
            department: { select: { name: true, code: true } },
          },
        },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        reviewedBy: { select: { id: true, officialEmail: true } },
      },
    }),
    prisma.leaveEncashmentRequest.count({ where }),
  ]);

  return {
    items: items.map((e) => ({
      ...e,
      daysRequested: Number(e.daysRequested),
      daysApproved: e.daysApproved !== null ? Number(e.daysApproved) : null,
    })),
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function createEncashmentRequest(
  auth: AuthContext,
  input: z.infer<typeof createEncashmentSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const targetEmployeeId = input.employeeId ?? auth.employeeProfileId;
  if (!targetEmployeeId) {
    throw new BusinessRuleError('Target employee profile is required');
  }

  const isHrActing =
    Boolean(auth.permissions[PERMISSIONS.BALANCE_ADJUST]) ||
    Boolean(auth.permissions[PERMISSIONS.BALANCE_ENCASH_APPROVE]);
  if (targetEmployeeId !== auth.employeeProfileId && !isHrActing) {
    throw new ForbiddenError('You can only request leave encashment for yourself');
  }

  const employee = await prisma.employeeProfile.findFirst({
    where: { id: targetEmployeeId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!employee) throw new NotFoundError('Employee not found');

  const leaveType = await prisma.leaveType.findFirst({
    where: { id: input.leaveTypeId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!leaveType) throw new NotFoundError('Leave type not found');

  const rule = await resolveEncashmentPolicyRule(
    auth.organizationId,
    employee.id,
    employee.leavePolicyId,
    leaveType.id,
    employee.timezone,
  );
  if (!rule || !rule.enabled) {
    throw new BusinessRuleError(`Leave encashment is not enabled for ${leaveType.name}`);
  }
  if (Number(rule.maxEncashmentDays) > 0 && input.daysRequested > Number(rule.maxEncashmentDays)) {
    throw new BusinessRuleError(
      `Requested days (${input.daysRequested}) exceed maximum encashment limit (${Number(rule.maxEncashmentDays)})`,
    );
  }

  const account = await prisma.leaveBalanceAccount.findUnique({
    where: {
      organizationId_employeeId_leaveTypeId_leaveYear: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        leaveYear: input.leaveYear,
      },
    },
  });
  const available = Number(account?.availableBalance ?? 0);
  const minRetain = Number(rule.minBalanceToRetain ?? 0);
  if (available - input.daysRequested < minRetain) {
    throw new BusinessRuleError(
      `Insufficient available balance (${available.toFixed(2)}d). Must retain at least ${minRetain.toFixed(2)}d after encashment.`,
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const req = await tx.leaveEncashmentRequest.create({
      data: {
        organizationId: auth.organizationId,
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        leaveYear: input.leaveYear,
        daysRequested: input.daysRequested,
        reason: input.reason,
        status: EncashmentStatus.PENDING,
      },
      include: {
        employee: { select: { id: true, employeeId: true, legalName: true } },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ENCASHMENT_REQUESTED',
      entityType: 'leave_encashment_request',
      entityId: req.id,
      newValues: {
        employeeId: employee.id,
        leaveTypeCode: leaveType.code,
        leaveYear: input.leaveYear,
        daysRequested: input.daysRequested,
      },
      reason: input.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return req;
  });

  return {
    ...created,
    daysRequested: Number(created.daysRequested),
    daysApproved: null,
  };
}

export async function approveEncashmentRequest(
  auth: AuthContext,
  requestId: string,
  input: z.infer<typeof approveEncashmentSchema>,
  idempotencyKey: string,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const existingReq = await prisma.leaveEncashmentRequest.findFirst({
    where: { id: requestId, organizationId: auth.organizationId },
    include: {
      employee: { include: { user: { select: { id: true, officialEmail: true } } } },
      leaveType: true,
    },
  });
  if (!existingReq) throw new NotFoundError('Encashment request not found');

  const rule = await resolveEncashmentPolicyRule(
    auth.organizationId,
    existingReq.employeeId,
    existingReq.employee.leavePolicyId,
    existingReq.leaveTypeId,
    existingReq.employee.timezone,
  );

  const result = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw<Array<{ id: string; status: string; idempotency_key: string | null }>>`
      SELECT id, status, idempotency_key FROM leave_encashment_requests
      WHERE id = ${requestId}::uuid AND organization_id = ${auth.organizationId}::uuid
      FOR UPDATE
    `;
    const locked = lockedRows[0];
    if (!locked) throw new NotFoundError('Encashment request not found');

    if (locked.idempotency_key === idempotencyKey) {
      const replayed = await tx.leaveEncashmentRequest.findFirst({
        where: { id: requestId, organizationId: auth.organizationId },
        include: {
          employee: { select: { id: true, employeeId: true, legalName: true } },
          leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        },
      });
      return { record: replayed!, replayed: true };
    }

    if (locked.status !== EncashmentStatus.PENDING) {
      throw new ConflictError(`Encashment request is already ${locked.status}`, ERROR_CODES.CONFLICT);
    }

    const daysToApprove = input.daysApproved ?? Number(existingReq.daysRequested);
    if (daysToApprove <= 0 || daysToApprove > Number(existingReq.daysRequested)) {
      throw new BusinessRuleError('Approved encashment days must be between 0 and requested days');
    }

    const account = await ensureAndLockBalanceAccount(
      tx,
      auth.organizationId,
      existingReq.employeeId,
      existingReq.leaveTypeId,
      existingReq.leaveYear,
    );
    const minRetain = Number(rule?.minBalanceToRetain ?? 0);
    if (account.availableBalance - daysToApprove < minRetain) {
      throw new BusinessRuleError(
        `Insufficient available balance (${account.availableBalance.toFixed(2)}d) to encash ${daysToApprove.toFixed(2)}d while retaining ${minRetain.toFixed(2)}d.`,
      );
    }

    const ledgerRes = await postLedgerTransaction(tx, {
      organizationId: auth.organizationId,
      employeeId: existingReq.employeeId,
      leaveTypeId: existingReq.leaveTypeId,
      leaveYear: existingReq.leaveYear,
      txType: LedgerTxType.ENCASHMENT,
      amount: daysToApprove,
      idempotencyKey: `encash:${requestId}:${idempotencyKey}`,
      reason: `Leave encashment approved (${daysToApprove}d): ${existingReq.reason}`,
      actorId: auth.userId,
    });

    const updated = await tx.leaveEncashmentRequest.update({
      where: { id: requestId },
      data: {
        status: EncashmentStatus.APPROVED,
        daysApproved: daysToApprove,
        reviewedById: auth.userId,
        reviewComment: input.comment ?? null,
        reviewedAt: new Date(),
        ledgerTxId: ledgerRes.transaction.id,
        idempotencyKey,
      },
      include: {
        employee: { select: { id: true, employeeId: true, legalName: true } },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ENCASHMENT_APPROVED',
      entityType: 'leave_encashment_request',
      entityId: updated.id,
      oldValues: { status: EncashmentStatus.PENDING },
      newValues: {
        status: EncashmentStatus.APPROVED,
        daysApproved: daysToApprove,
        ledgerTxId: ledgerRes.transaction.id,
      },
      reason: input.comment ?? existingReq.reason,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { record: updated, replayed: false };
  });

  if (!result.replayed) {
    await dispatchNotification({
      organizationId: auth.organizationId,
      eventKey: NOTIFICATION_EVENTS.ENCASHMENT_DECISION,
      dedupeKey: `encash-decision:${result.record.id}:APPROVED`,
      recipient: {
        userId: existingReq.employee.user.id,
        email: existingReq.employee.user.officialEmail,
        name: existingReq.employee.legalName,
      },
      variables: {
        decision: 'APPROVED',
        leaveTypeName: existingReq.leaveType.name,
        leaveYear: existingReq.leaveYear,
        days: Number(result.record.daysApproved ?? result.record.daysRequested),
        comment: input.comment ?? '',
      },
      entityType: 'leave_encashment_request',
      entityId: result.record.id,
    });
  }

  return {
    ...result.record,
    daysRequested: Number(result.record.daysRequested),
    daysApproved: result.record.daysApproved !== null ? Number(result.record.daysApproved) : null,
    replayed: result.replayed,
  };
}

export async function rejectEncashmentRequest(
  auth: AuthContext,
  requestId: string,
  input: z.infer<typeof rejectEncashmentSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const existingReq = await prisma.leaveEncashmentRequest.findFirst({
    where: { id: requestId, organizationId: auth.organizationId },
    include: {
      employee: { include: { user: { select: { id: true, officialEmail: true } } } },
      leaveType: true,
    },
  });
  if (!existingReq) throw new NotFoundError('Encashment request not found');
  if (existingReq.status !== EncashmentStatus.PENDING) {
    throw new ConflictError(`Encashment request is already ${existingReq.status}`, ERROR_CODES.CONFLICT);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.leaveEncashmentRequest.update({
      where: { id: requestId },
      data: {
        status: EncashmentStatus.REJECTED,
        reviewedById: auth.userId,
        reviewComment: input.comment,
        reviewedAt: new Date(),
      },
      include: {
        employee: { select: { id: true, employeeId: true, legalName: true } },
        leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ENCASHMENT_REJECTED',
      entityType: 'leave_encashment_request',
      entityId: rec.id,
      oldValues: { status: EncashmentStatus.PENDING },
      newValues: { status: EncashmentStatus.REJECTED },
      reason: input.comment,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return rec;
  });

  await dispatchNotification({
    organizationId: auth.organizationId,
    eventKey: NOTIFICATION_EVENTS.ENCASHMENT_DECISION,
    dedupeKey: `encash-decision:${updated.id}:REJECTED`,
    recipient: {
      userId: existingReq.employee.user.id,
      email: existingReq.employee.user.officialEmail,
      name: existingReq.employee.legalName,
    },
    variables: {
      decision: 'REJECTED',
      leaveTypeName: existingReq.leaveType.name,
      leaveYear: existingReq.leaveYear,
      days: Number(existingReq.daysRequested),
      comment: input.comment,
    },
    entityType: 'leave_encashment_request',
    entityId: updated.id,
  });

  return {
    ...updated,
    daysRequested: Number(updated.daysRequested),
    daysApproved: null,
  };
}

function csvEscape(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function exportEncashmentsPayrollCsv(
  auth: AuthContext,
  query: z.infer<typeof exportEncashmentsQuerySchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const statuses: EncashmentStatus[] = query.includeExported
    ? [EncashmentStatus.APPROVED, EncashmentStatus.EXPORTED]
    : [EncashmentStatus.APPROVED];

  const records = await prisma.leaveEncashmentRequest.findMany({
    where: {
      organizationId: auth.organizationId,
      status: { in: statuses },
      ...(query.leaveYear ? { leaveYear: query.leaveYear } : {}),
    },
    include: {
      employee: {
        select: {
          employeeId: true,
          legalName: true,
          officialEmail: true,
          department: { select: { code: true, name: true } },
          location: { select: { code: true, name: true } },
        },
      },
      leaveType: { select: { code: true, name: true } },
    },
    orderBy: [{ leaveYear: 'desc' }, { reviewedAt: 'asc' }],
  });

  const batchRef =
    query.payrollBatchRef ??
    `PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  if (query.markExported) {
    const approvedIds = records
      .filter((r) => r.status === EncashmentStatus.APPROVED)
      .map((r) => r.id);
    if (approvedIds.length > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.leaveEncashmentRequest.updateMany({
          where: { id: { in: approvedIds }, organizationId: auth.organizationId },
          data: {
            status: EncashmentStatus.EXPORTED,
            exportedAt: new Date(),
            payrollBatchRef: batchRef,
          },
        });
        await recordAuditLog(tx, {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ENCASHMENT_PAYROLL_EXPORTED',
          entityType: 'leave_encashment_batch',
          entityId: batchRef,
          newValues: { batchRef, count: approvedIds.length, requestIds: approvedIds },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
      });
    }
  }

  const header = [
    'employeeId',
    'legalName',
    'officialEmail',
    'departmentCode',
    'locationCode',
    'leaveTypeCode',
    'leaveTypeName',
    'leaveYear',
    'daysApproved',
    'status',
    'approvedAt',
    'payrollBatchRef',
  ].join(',');

  const lines = records.map((r) =>
    [
      csvEscape(r.employee.employeeId),
      csvEscape(r.employee.legalName),
      csvEscape(r.employee.officialEmail),
      csvEscape(r.employee.department.code),
      csvEscape(r.employee.location.code),
      csvEscape(r.leaveType.code),
      csvEscape(r.leaveType.name),
      csvEscape(r.leaveYear),
      csvEscape(Number(r.daysApproved ?? r.daysRequested).toFixed(3)),
      csvEscape(query.markExported && r.status === EncashmentStatus.APPROVED ? 'EXPORTED' : r.status),
      csvEscape(r.reviewedAt?.toISOString() ?? ''),
      csvEscape(r.payrollBatchRef ?? (query.markExported ? batchRef : '')),
    ].join(','),
  );

  return {
    csv: [header, ...lines].join('\n'),
    batchRef,
    count: records.length,
  };
}
