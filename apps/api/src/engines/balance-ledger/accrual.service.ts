import { AccrualFrequency, EmploymentStatus, LedgerTxType } from '@prisma/client';
import type { LeaveYearType } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { resolveEffectivePolicyVersion } from '../../modules/policies/policies.resolver.js';
import { recordAuditLog } from '../../modules/audit/audit.service.js';
import {
  applyRounding,
  calculateProratedEntitlement,
  computeLeaveYearBounds,
  dateToIsoUtc,
  diffDaysIso,
  getTodayIsoInTimezone,
  parseIsoDateParts,
  resolveEffectiveEntitlement,
} from '../leave-calculation/index.js';
import { postLedgerTransaction } from './ledger.service.js';

export interface RunAccrualInput {
  organizationId: string;
  actorId?: string | null;
  asOfDate?: string; // YYYY-MM-DD
  periodOverride?: string;
  requestId?: string;
}

export interface RunAccrualSummary {
  jobId: string;
  asOfDate: string;
  processedEmployees: number;
  creditedCount: number;
  skippedCount: number;
  totalCreditedDays: number;
}

function buildPeriodKey(
  frequency: AccrualFrequency,
  leaveYear: number,
  asOfParts: { year: number; month: number; day: number },
  asOfIso: string,
): string {
  switch (frequency) {
    case AccrualFrequency.FRONT_LOADED:
      return `LY-${leaveYear}`;
    case AccrualFrequency.MONTHLY:
      return `${asOfParts.year}-${String(asOfParts.month).padStart(2, '0')}`;
    case AccrualFrequency.QUARTERLY: {
      const q = Math.floor((asOfParts.month - 1) / 3) + 1;
      return `${asOfParts.year}-Q${q}`;
    }
    case AccrualFrequency.DAILY:
      return asOfIso;
    case AccrualFrequency.CUSTOM:
      return `${asOfParts.year}-${String(asOfParts.month).padStart(2, '0')}`;
  }
}

export async function runAccrualJob(input: RunAccrualInput): Promise<RunAccrualSummary> {
  const org = await prisma.organization.findFirst({
    where: { id: input.organizationId },
    select: { id: true, defaultTimezone: true },
  });
  if (!org) {
    throw new Error('Organization not found for accrual job');
  }

  const asOfIso = input.asOfDate ?? getTodayIsoInTimezone(org.defaultTimezone);
  const asOfParts = parseIsoDateParts(asOfIso);
  const asOfDateObj = new Date(`${asOfIso}T00:00:00.000Z`);
  const jobPeriodKey = input.periodOverride ?? `${asOfParts.year}-${String(asOfParts.month).padStart(2, '0')}`;

  const job = await prisma.scheduledJob.create({
    data: {
      organizationId: input.organizationId,
      jobType: 'LEAVE_ACCRUAL',
      periodKey: jobPeriodKey,
      status: 'RUNNING',
    },
  });

  let processedEmployees = 0;
  let creditedCount = 0;
  let skippedCount = 0;
  let totalCreditedDays = 0;

  try {
    const employees = await prisma.employeeProfile.findMany({
      where: {
        organizationId: input.organizationId,
        deletedAt: null,
        employmentStatus: { in: [EmploymentStatus.ACTIVE, EmploymentStatus.PROBATION] },
        joiningDate: { lte: asOfDateObj },
      },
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
    });

    const policyIds = Array.from(
      new Set(
        employees
          .map((e) => e.policyAssignments[0]?.policyId ?? e.leavePolicyId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const policies = await prisma.leavePolicy.findMany({
      where: { organizationId: input.organizationId, id: { in: policyIds }, isActive: true, deletedAt: null },
      include: {
        versions: {
          include: {
            leaveTypes: {
              include: {
                leaveType: true,
                accrualRule: true,
                entitlements: true,
              },
            },
          },
        },
      },
    });
    const policyMap = new Map(policies.map((p) => [p.id, p]));

    for (const emp of employees) {
      processedEmployees += 1;
      const assignedPolicyId = emp.policyAssignments[0]?.policyId ?? emp.leavePolicyId;
      if (!assignedPolicyId) continue;

      const policy = policyMap.get(assignedPolicyId);
      if (!policy) continue;

      const activeVersion = resolveEffectivePolicyVersion(policy.versions, asOfDateObj, false);
      if (!activeVersion) continue;

      const lyType = activeVersion.leaveYearType as LeaveYearType;
      const bounds = computeLeaveYearBounds(asOfIso, lyType, activeVersion.leaveYearStartMonth);
      const joiningIso = dateToIsoUtc(emp.joiningDate);

      for (const plt of activeVersion.leaveTypes) {
        if (!plt.leaveType.isActive) continue;
        if (emp.employmentStatus === EmploymentStatus.PROBATION && !plt.probationEligible) {
          skippedCount += 1;
          continue;
        }

        const baseEntitlement = resolveEffectiveEntitlement(
          Number(plt.annualEntitlement),
          plt.entitlements.map((e) => ({
            employmentTypeId: e.employmentTypeId,
            tenureMinMonths: e.tenureMinMonths,
            tenureMaxMonths: e.tenureMaxMonths,
            entitlementDays: Number(e.entitlementDays),
          })),
          emp.employmentTypeId,
          joiningIso,
          asOfIso,
        );

        if (baseEntitlement <= 0) {
          skippedCount += 1;
          continue;
        }

        const rule = plt.accrualRule;
        const frequency = rule?.frequency ?? AccrualFrequency.FRONT_LOADED;
        const prorationMethod = rule?.prorationMethod ?? 'DAILY_PRO_RATA';
        const roundingMode = rule?.roundingMode ?? 'NEAREST_HALF';

        const proratedAnnual = calculateProratedEntitlement({
          annualEntitlement: baseEntitlement,
          leaveYearStartIso: bounds.startIso,
          leaveYearEndIso: bounds.endIso,
          joiningDateIso: joiningIso,
          prorationMethod,
          joiningCutoffDay: rule?.joiningCutoffDay ?? 15,
          roundingMode,
        });

        if (proratedAnnual <= 0) {
          skippedCount += 1;
          continue;
        }

        const periodKey = input.periodOverride ?? buildPeriodKey(frequency, bounds.leaveYear, asOfParts, asOfIso);

        let increment = 0;
        if (frequency === AccrualFrequency.FRONT_LOADED) {
          increment = proratedAnnual;
        } else if (frequency === AccrualFrequency.MONTHLY || frequency === AccrualFrequency.CUSTOM) {
          increment = applyRounding(baseEntitlement / 12, roundingMode);
        } else if (frequency === AccrualFrequency.QUARTERLY) {
          increment = applyRounding(baseEntitlement / 4, roundingMode);
        } else if (frequency === AccrualFrequency.DAILY) {
          const totalDays = diffDaysIso(bounds.endIso, bounds.startIso) + 1;
          increment = Math.round((baseEntitlement / totalDays) * 1000) / 1000;
        }

        if (increment <= 0) {
          skippedCount += 1;
          continue;
        }

        const result = await prisma.$transaction(async (tx) => {
          // Ensure we do not exceed proratedAnnual for the leave year
          const account = await tx.leaveBalanceAccount.findUnique({
            where: {
              organizationId_employeeId_leaveTypeId_leaveYear: {
                organizationId: input.organizationId,
                employeeId: emp.id,
                leaveTypeId: plt.leaveTypeId,
                leaveYear: bounds.leaveYear,
              },
            },
          });
          const alreadyAccrued = Number(account?.accrued ?? 0);
          const remainingCap = Math.max(0, Math.round((proratedAnnual - alreadyAccrued) * 1000) / 1000);
          const creditAmount = Math.min(increment, remainingCap);
          if (creditAmount <= 0) {
            return { replayed: true, credited: 0 };
          }

          const res = await postLedgerTransaction(tx, {
            organizationId: input.organizationId,
            employeeId: emp.id,
            leaveTypeId: plt.leaveTypeId,
            leaveYear: bounds.leaveYear,
            txType: LedgerTxType.ACCRUAL,
            amount: creditAmount,
            periodKey,
            idempotencyKey: `accrual:${input.organizationId}:${emp.id}:${plt.leaveTypeId}:${periodKey}`,
            reason: `Scheduled ${frequency} accrual for period ${periodKey}`,
            actorId: input.actorId ?? null,
          });
          return { replayed: res.replayed, credited: res.replayed ? 0 : creditAmount };
        });

        if (result.replayed) {
          skippedCount += 1;
        } else {
          creditedCount += 1;
          totalCreditedDays = Math.round((totalCreditedDays + result.credited) * 1000) / 1000;
        }
      }
    }

    const summary: RunAccrualSummary = {
      jobId: job.id,
      asOfDate: asOfIso,
      processedEmployees,
      creditedCount,
      skippedCount,
      totalCreditedDays,
    };

    await prisma.$transaction(async (tx) => {
      await tx.scheduledJob.update({
        where: { id: job.id },
        data: {
          status: 'COMPLETED',
          finishedAt: new Date(),
          summaryJson: summary as unknown as object,
        },
      });
      await recordAuditLog(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId ?? null,
        action: 'LEAVE_ACCRUAL_JOB_COMPLETED',
        entityType: 'scheduled_job',
        entityId: job.id,
        newValues: summary,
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
