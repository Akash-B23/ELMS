import { EmploymentStatus, LedgerTxType } from '@prisma/client';
import type { LeaveYearType } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { resolveEffectivePolicyVersion } from '../../modules/policies/policies.resolver.js';
import { recordAuditLog } from '../../modules/audit/audit.service.js';
import {
  computeLeaveYearBounds,
  getTodayIsoInTimezone,
} from '../leave-calculation/index.js';
import {
  computeCarryForwardExpiryDateIso,
  computeUnusedCarryForwardToExpire,
  computeYearEndCarryForwardAmounts,
  type CarryForwardCalculationInput,
} from './carry-forward.calc.js';
import { ensureAndLockBalanceAccount, postLedgerTransaction } from './ledger.service.js';

export {
  computeCarryForwardExpiryDateIso,
  computeUnusedCarryForwardToExpire,
  computeYearEndCarryForwardAmounts,
  type CarryForwardCalculationInput,
};

export interface CarryForwardItemPreview {
  employeeId: string;
  employeeCode: string;
  legalName: string;
  leaveTypeId: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  fromLeaveYear: number;
  toLeaveYear: number;
  availableBefore: number;
  carryForwardAmount: number;
  expiredAmount: number;
  expiryDate: string | null;
  alreadyProcessed: boolean;
}

export interface RunYearEndCarryForwardInput {
  organizationId: string;
  actorId?: string | null;
  fromLeaveYear: number;
  mode: 'PREVIEW' | 'EXECUTE';
  requestId?: string;
}

export interface RunYearEndCarryForwardSummary {
  jobId: string | null;
  mode: 'PREVIEW' | 'EXECUTE';
  fromLeaveYear: number;
  toLeaveYear: number;
  processedAccounts: number;
  carriedCount: number;
  expiredCount: number;
  totalCarriedDays: number;
  totalExpiredDays: number;
  items: CarryForwardItemPreview[];
}

export async function runYearEndCarryForwardJob(
  input: RunYearEndCarryForwardInput,
): Promise<RunYearEndCarryForwardSummary> {
  const toLeaveYear = input.fromLeaveYear + 1;
  const endOfFromYearDate = new Date(Date.UTC(input.fromLeaveYear, 11, 31));
  const startOfToYearDate = new Date(Date.UTC(toLeaveYear, 0, 1));

  const accounts = await prisma.leaveBalanceAccount.findMany({
    where: {
      organizationId: input.organizationId,
      leaveYear: input.fromLeaveYear,
      employee: {
        deletedAt: null,
        employmentStatus: { in: [EmploymentStatus.ACTIVE, EmploymentStatus.PROBATION, EmploymentStatus.NOTICE] },
      },
    },
    include: {
      employee: {
        include: {
          policyAssignments: {
            where: {
              effectiveFrom: { lte: endOfFromYearDate },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: endOfFromYearDate } }],
            },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
          },
        },
      },
      leaveType: true,
    },
    orderBy: [{ employee: { employeeId: 'asc' } }, { leaveType: { code: 'asc' } }],
  });

  const policyIds = Array.from(
    new Set(
      accounts
        .map((a) => a.employee.policyAssignments[0]?.policyId ?? a.employee.leavePolicyId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const policies = policyIds.length
    ? await prisma.leavePolicy.findMany({
        where: { organizationId: input.organizationId, id: { in: policyIds }, deletedAt: null },
        include: {
          versions: {
            include: {
              leaveTypes: {
                include: { carryForwardRule: true },
              },
            },
          },
        },
      })
    : [];
  const policyMap = new Map(policies.map((p) => [p.id, p]));

  const cfPeriodKey = `CF-${input.fromLeaveYear}-TO-${toLeaveYear}`;
  const expPeriodKey = `YEAR_END_EXPIRY-${input.fromLeaveYear}`;

  const existingCfTxs = await prisma.leaveBalanceTransaction.findMany({
    where: {
      organizationId: input.organizationId,
      OR: [
        { txType: LedgerTxType.CARRY_FORWARD, periodKey: cfPeriodKey },
        { txType: LedgerTxType.EXPIRY, periodKey: expPeriodKey },
      ],
    },
    select: { employeeId: true, leaveTypeId: true },
  });
  const processedSet = new Set(existingCfTxs.map((t) => `${t.employeeId}::${t.leaveTypeId}`));

  const items: CarryForwardItemPreview[] = [];
  for (const acc of accounts) {
    const policyId = acc.employee.policyAssignments[0]?.policyId ?? acc.employee.leavePolicyId;
    const policy = policyId ? policyMap.get(policyId) : undefined;
    const version = policy ? resolveEffectivePolicyVersion(policy.versions, endOfFromYearDate, false) : null;
    const plt = version?.leaveTypes.find((x) => x.leaveTypeId === acc.leaveTypeId);
    const cfRule = plt?.carryForwardRule;

    const avail = Number(acc.availableBalance);
    const { carryForwardAmount, expiredAmount } = computeYearEndCarryForwardAmounts({
      availableBalance: avail,
      enabled: Boolean(cfRule?.enabled),
      maxCarryForwardDays: Number(cfRule?.maxCarryForwardDays ?? 0),
    });

    if (carryForwardAmount <= 0 && expiredAmount <= 0) continue;

    const bounds = computeLeaveYearBounds(
      startOfToYearDate.toISOString().slice(0, 10),
      (version?.leaveYearType as LeaveYearType) ?? 'CALENDAR',
      version?.leaveYearStartMonth ?? 1,
    );
    const expiryDate = cfRule?.enabled
      ? computeCarryForwardExpiryDateIso(bounds.startIso, cfRule.expiryMonths)
      : null;

    items.push({
      employeeId: acc.employeeId,
      employeeCode: acc.employee.employeeId,
      legalName: acc.employee.legalName,
      leaveTypeId: acc.leaveTypeId,
      leaveTypeCode: acc.leaveType.code,
      leaveTypeName: acc.leaveType.name,
      fromLeaveYear: input.fromLeaveYear,
      toLeaveYear,
      availableBefore: avail,
      carryForwardAmount,
      expiredAmount,
      expiryDate,
      alreadyProcessed: processedSet.has(`${acc.employeeId}::${acc.leaveTypeId}`),
    });
  }

  if (input.mode === 'PREVIEW') {
    return {
      jobId: null,
      mode: 'PREVIEW',
      fromLeaveYear: input.fromLeaveYear,
      toLeaveYear,
      processedAccounts: items.length,
      carriedCount: items.filter((i) => i.carryForwardAmount > 0 && !i.alreadyProcessed).length,
      expiredCount: items.filter((i) => i.expiredAmount > 0 && !i.alreadyProcessed).length,
      totalCarriedDays: Math.round(items.reduce((s, i) => s + i.carryForwardAmount, 0) * 1000) / 1000,
      totalExpiredDays: Math.round(items.reduce((s, i) => s + i.expiredAmount, 0) * 1000) / 1000,
      items,
    };
  }

  const job = await prisma.scheduledJob.create({
    data: {
      organizationId: input.organizationId,
      jobType: 'LEAVE_YEAR_END',
      periodKey: cfPeriodKey,
      status: 'RUNNING',
    },
  });

  let carriedCount = 0;
  let expiredCount = 0;
  let totalCarriedDays = 0;
  let totalExpiredDays = 0;

  try {
    for (const item of items) {
      await prisma.$transaction(async (tx) => {
        const fromAcc = await ensureAndLockBalanceAccount(
          tx,
          input.organizationId,
          item.employeeId,
          item.leaveTypeId,
          input.fromLeaveYear,
        );
        const { carryForwardAmount, expiredAmount } = computeYearEndCarryForwardAmounts({
          availableBalance: fromAcc.availableBalance,
          enabled: item.carryForwardAmount > 0,
          maxCarryForwardDays: item.carryForwardAmount,
        });

        if (expiredAmount > 0) {
          const expRes = await postLedgerTransaction(tx, {
            organizationId: input.organizationId,
            employeeId: item.employeeId,
            leaveTypeId: item.leaveTypeId,
            leaveYear: input.fromLeaveYear,
            txType: LedgerTxType.EXPIRY,
            amount: expiredAmount,
            periodKey: expPeriodKey,
            idempotencyKey: `yearend-exp:${input.organizationId}:${item.employeeId}:${item.leaveTypeId}:${input.fromLeaveYear}`,
            reason: `Year-end lapse/expiry for ${input.fromLeaveYear}`,
            actorId: input.actorId ?? null,
          });
          if (!expRes.replayed) {
            expiredCount += 1;
            totalExpiredDays = Math.round((totalExpiredDays + expiredAmount) * 1000) / 1000;
          }
        }

        if (carryForwardAmount > 0) {
          const cfRes = await postLedgerTransaction(tx, {
            organizationId: input.organizationId,
            employeeId: item.employeeId,
            leaveTypeId: item.leaveTypeId,
            leaveYear: toLeaveYear,
            txType: LedgerTxType.CARRY_FORWARD,
            amount: carryForwardAmount,
            periodKey: cfPeriodKey,
            idempotencyKey: `yearend-cf:${input.organizationId}:${item.employeeId}:${item.leaveTypeId}:${cfPeriodKey}`,
            reason: `Year-end carry-forward from ${input.fromLeaveYear} to ${toLeaveYear}`,
            actorId: input.actorId ?? null,
          });
          if (!cfRes.replayed) {
            carriedCount += 1;
            totalCarriedDays = Math.round((totalCarriedDays + carryForwardAmount) * 1000) / 1000;
          }
        }
      });
    }

    const summary: RunYearEndCarryForwardSummary = {
      jobId: job.id,
      mode: 'EXECUTE',
      fromLeaveYear: input.fromLeaveYear,
      toLeaveYear,
      processedAccounts: items.length,
      carriedCount,
      expiredCount,
      totalCarriedDays,
      totalExpiredDays,
      items,
    };

    await prisma.$transaction(async (tx) => {
      await tx.scheduledJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          summaryJson: {
            fromLeaveYear: input.fromLeaveYear,
            toLeaveYear,
            processedAccounts: items.length,
            carriedCount,
            expiredCount,
            totalCarriedDays,
            totalExpiredDays,
          },
        },
      });
      await recordAuditLog(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId ?? null,
        action: 'LEAVE_YEAR_END_COMPLETED',
        entityType: 'scheduled_job',
        entityId: job.id,
        newValues: {
          fromLeaveYear: input.fromLeaveYear,
          toLeaveYear,
          carriedCount,
          expiredCount,
          totalCarriedDays,
          totalExpiredDays,
        },
        requestId: input.requestId,
      });
    });

    return summary;
  } catch (error) {
    await prisma.scheduledJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        summaryJson: { error: error instanceof Error ? error.message : 'Unknown error' },
      },
    });
    throw error;
  }
}

export interface RunCarryForwardExpiryInput {
  organizationId: string;
  actorId?: string | null;
  leaveYear: number;
  asOfDate?: string;
  mode: 'PREVIEW' | 'EXECUTE';
  requestId?: string;
}

export async function runCarryForwardExpiryJob(input: RunCarryForwardExpiryInput) {
  const org = await prisma.organization.findFirst({
    where: { id: input.organizationId },
    select: { id: true, defaultTimezone: true },
  });
  const asOfIso = input.asOfDate ?? getTodayIsoInTimezone(org?.defaultTimezone ?? 'UTC');
  const asOfDateObj = new Date(`${asOfIso}T00:00:00.000Z`);

  const accounts = await prisma.leaveBalanceAccount.findMany({
    where: {
      organizationId: input.organizationId,
      leaveYear: input.leaveYear,
      carryForward: { gt: 0 },
      employee: { deletedAt: null },
    },
    include: {
      employee: {
        include: {
          policyAssignments: {
            where: {
              effectiveFrom: { lte: asOfDateObj },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDateObj } }],
            },
            orderBy: { effectiveFrom: 'desc' },
            take: 1,
          },
        },
      },
      leaveType: true,
    },
  });

  const policyIds = Array.from(
    new Set(
      accounts
        .map((a) => a.employee.policyAssignments[0]?.policyId ?? a.employee.leavePolicyId)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const policies = policyIds.length
    ? await prisma.leavePolicy.findMany({
        where: { organizationId: input.organizationId, id: { in: policyIds }, deletedAt: null },
        include: {
          versions: {
            include: {
              leaveTypes: { include: { carryForwardRule: true } },
            },
          },
        },
      })
    : [];
  const policyMap = new Map(policies.map((p) => [p.id, p]));

  const expiryPeriodKey = `CF_EXPIRY-${input.leaveYear}`;
  const previewItems: Array<{
    employeeId: string;
    employeeCode: string;
    legalName: string;
    leaveTypeId: string;
    leaveTypeCode: string;
    leaveTypeName: string;
    expiryDate: string;
    amountToExpire: number;
  }> = [];

  for (const acc of accounts) {
    const policyId = acc.employee.policyAssignments[0]?.policyId ?? acc.employee.leavePolicyId;
    const policy = policyId ? policyMap.get(policyId) : undefined;
    const version = policy ? resolveEffectivePolicyVersion(policy.versions, asOfDateObj, false) : null;
    const plt = version?.leaveTypes.find((x) => x.leaveTypeId === acc.leaveTypeId);
    const cfRule = plt?.carryForwardRule;
    if (!cfRule?.enabled || !cfRule.expiryMonths) continue;

    const bounds = computeLeaveYearBounds(
      `${input.leaveYear}-01-01`,
      (version?.leaveYearType as LeaveYearType) ?? 'CALENDAR',
      version?.leaveYearStartMonth ?? 1,
    );
    const expiryDate = computeCarryForwardExpiryDateIso(bounds.startIso, cfRule.expiryMonths);
    if (!expiryDate || asOfIso <= expiryDate) continue;

    const amountToExpire = computeUnusedCarryForwardToExpire({
      carryForward: Number(acc.carryForward),
      openingBalance: Number(acc.openingBalance),
      accrued: Number(acc.accrued),
      adjusted: Number(acc.adjusted),
      consumed: Number(acc.consumed),
      encashed: Number(acc.encashed),
      alreadyExpired: Number(acc.expired),
      availableBalance: Number(acc.availableBalance),
      consumptionPriority: cfRule.consumptionPriority,
    });

    if (amountToExpire <= 0) continue;

    previewItems.push({
      employeeId: acc.employeeId,
      employeeCode: acc.employee.employeeId,
      legalName: acc.employee.legalName,
      leaveTypeId: acc.leaveTypeId,
      leaveTypeCode: acc.leaveType.code,
      leaveTypeName: acc.leaveType.name,
      expiryDate,
      amountToExpire,
    });
  }

  if (input.mode === 'PREVIEW') {
    return {
      jobId: null,
      mode: 'PREVIEW' as const,
      leaveYear: input.leaveYear,
      asOfDate: asOfIso,
      expiredCount: previewItems.length,
      totalExpiredDays: Math.round(previewItems.reduce((s, i) => s + i.amountToExpire, 0) * 1000) / 1000,
      items: previewItems,
    };
  }

  const job = await prisma.scheduledJob.create({
    data: {
      organizationId: input.organizationId,
      jobType: 'CARRY_FORWARD_EXPIRY',
      periodKey: expiryPeriodKey,
      status: 'RUNNING',
    },
  });

  let expiredCount = 0;
  let totalExpiredDays = 0;

  try {
    for (const item of previewItems) {
      await prisma.$transaction(async (tx) => {
        await ensureAndLockBalanceAccount(
          tx,
          input.organizationId,
          item.employeeId,
          item.leaveTypeId,
          input.leaveYear,
        );
        const res = await postLedgerTransaction(tx, {
          organizationId: input.organizationId,
          employeeId: item.employeeId,
          leaveTypeId: item.leaveTypeId,
          leaveYear: input.leaveYear,
          txType: LedgerTxType.EXPIRY,
          amount: item.amountToExpire,
          periodKey: expiryPeriodKey,
          idempotencyKey: `cf-expiry:${input.organizationId}:${item.employeeId}:${item.leaveTypeId}:${input.leaveYear}`,
          reason: `Unused carry-forward expired after ${item.expiryDate}`,
          actorId: input.actorId ?? null,
        });
        if (!res.replayed) {
          expiredCount += 1;
          totalExpiredDays = Math.round((totalExpiredDays + item.amountToExpire) * 1000) / 1000;
        }
      });
    }

    const summary = {
      jobId: job.id,
      mode: 'EXECUTE' as const,
      leaveYear: input.leaveYear,
      asOfDate: asOfIso,
      expiredCount,
      totalExpiredDays,
      items: previewItems,
    };

    await prisma.$transaction(async (tx) => {
      await tx.scheduledJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          summaryJson: { leaveYear: input.leaveYear, asOfDate: asOfIso, expiredCount, totalExpiredDays },
        },
      });
      await recordAuditLog(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId ?? null,
        action: 'CARRY_FORWARD_EXPIRY_COMPLETED',
        entityType: 'scheduled_job',
        entityId: job.id,
        newValues: { leaveYear: input.leaveYear, asOfDate: asOfIso, expiredCount, totalExpiredDays },
        requestId: input.requestId,
      });
    });

    return summary;
  } catch (error) {
    await prisma.scheduledJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        summaryJson: { error: error instanceof Error ? error.message : 'Unknown error' },
      },
    });
    throw error;
  }
}
