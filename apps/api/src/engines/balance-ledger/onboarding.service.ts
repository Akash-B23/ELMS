import { EmploymentStatus, LedgerTxType, Prisma } from '@prisma/client';
import type { LeaveYearType } from '@elms/shared';
import { resolveEffectivePolicyVersion } from '../../modules/policies/policies.resolver.js';
import {
  calculateProratedEntitlement,
  computeLeaveYearBounds,
  dateToIsoUtc,
  resolveEffectiveEntitlement,
} from '../leave-calculation/index.js';
import { ensureAndLockBalanceAccount, postLedgerTransaction } from './ledger.service.js';

export interface InitializeBalancesInput {
  organizationId: string;
  employeeId: string;
  employmentTypeId: string;
  employmentStatus: EmploymentStatus;
  effectiveDate: Date;
  leavePolicyId: string;
  actorId?: string | null;
  mode: 'ONBOARDING' | 'REHIRE';
  episodeNumber?: number;
  reason?: string;
}

export async function initializeProratedBalancesForEmployee(
  tx: Prisma.TransactionClient,
  input: InitializeBalancesInput,
): Promise<{ leaveYear: number; initialized: Array<{ leaveTypeCode: string; amount: number }> }> {
  const effectiveIso = dateToIsoUtc(input.effectiveDate);
  const policy = await tx.leavePolicy.findFirst({
    where: { id: input.leavePolicyId, organizationId: input.organizationId, deletedAt: null },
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
  if (!policy) {
    return { leaveYear: Number(effectiveIso.slice(0, 4)), initialized: [] };
  }

  const activeVersion = resolveEffectivePolicyVersion(policy.versions, input.effectiveDate, false);
  if (!activeVersion) {
    return { leaveYear: Number(effectiveIso.slice(0, 4)), initialized: [] };
  }

  const bounds = computeLeaveYearBounds(
    effectiveIso,
    activeVersion.leaveYearType as LeaveYearType,
    activeVersion.leaveYearStartMonth,
  );

  const initialized: Array<{ leaveTypeCode: string; amount: number }> = [];

  for (const plt of activeVersion.leaveTypes) {
    if (!plt.leaveType.isActive) continue;
    if (input.employmentStatus === EmploymentStatus.PROBATION && !plt.probationEligible) {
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
      input.employmentTypeId,
      effectiveIso,
      effectiveIso,
    );

    if (baseEntitlement <= 0) {
      // Ensure account exists with 0 balance for tracking (e.g. UNPAID)
      await ensureAndLockBalanceAccount(
        tx,
        input.organizationId,
        input.employeeId,
        plt.leaveTypeId,
        bounds.leaveYear,
      );
      continue;
    }

    const rule = plt.accrualRule;
    const prorated = calculateProratedEntitlement({
      annualEntitlement: baseEntitlement,
      leaveYearStartIso: bounds.startIso,
      leaveYearEndIso: bounds.endIso,
      joiningDateIso: effectiveIso,
      prorationMethod: rule?.prorationMethod ?? 'DAILY_PRO_RATA',
      joiningCutoffDay: rule?.joiningCutoffDay ?? 15,
      roundingMode: rule?.roundingMode ?? 'NEAREST_HALF',
    });

    if (prorated <= 0) continue;

    if (input.mode === 'ONBOARDING') {
      const periodKey = `OPENING-${bounds.leaveYear}`;
      await postLedgerTransaction(tx, {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        leaveTypeId: plt.leaveTypeId,
        leaveYear: bounds.leaveYear,
        txType: LedgerTxType.OPENING,
        amount: prorated,
        periodKey,
        idempotencyKey: `onboard:${input.organizationId}:${input.employeeId}:${plt.leaveTypeId}:${bounds.leaveYear}`,
        reason: input.reason ?? `Prorated opening entitlement on onboarding (${effectiveIso})`,
        actorId: input.actorId ?? null,
      });
    } else {
      const ep = input.episodeNumber ?? 2;
      const existingOpening = await tx.leaveBalanceTransaction.findFirst({
        where: {
          organizationId: input.organizationId,
          employeeId: input.employeeId,
          leaveTypeId: plt.leaveTypeId,
          txType: LedgerTxType.OPENING,
          periodKey: `OPENING-${bounds.leaveYear}`,
        },
      });
      const txType = existingOpening ? LedgerTxType.ADJUSTMENT : LedgerTxType.OPENING;
      const periodKey = existingOpening
        ? `REHIRE-EP${ep}-${bounds.leaveYear}`
        : `OPENING-${bounds.leaveYear}`;
      await postLedgerTransaction(tx, {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        leaveTypeId: plt.leaveTypeId,
        leaveYear: bounds.leaveYear,
        txType,
        amount: prorated,
        periodKey,
        idempotencyKey: `rehire:ep${ep}:${input.organizationId}:${input.employeeId}:${plt.leaveTypeId}:${bounds.leaveYear}`,
        reason: input.reason ?? `Prorated entitlement on rehire episode #${ep} (${effectiveIso})`,
        actorId: input.actorId ?? null,
      });
    }

    initialized.push({ leaveTypeCode: plt.leaveType.code, amount: prorated });
  }

  return { leaveYear: bounds.leaveYear, initialized };
}
