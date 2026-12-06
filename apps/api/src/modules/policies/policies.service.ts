import { PolicyVersionStatus, Prisma } from '@prisma/client';
import { ERROR_CODES } from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { resolveEffectivePolicyVersion } from './policies.resolver.js';
import type {
  assignPolicySchema,
  createPolicySchema,
  policyLeaveTypeConfigSchema,
  policyVersionInputSchema,
  updatePolicySchema,
} from './policies.schema.js';

const versionInclude = {
  leaveTypes: {
    include: {
      leaveType: { select: { id: true, code: true, name: true, displayColor: true, category: true, isPaid: true } },
      accrualRule: true,
      carryForwardRule: true,
      encashmentRule: true,
      entitlements: { include: { employmentType: { select: { id: true, code: true, name: true } } } },
    },
  },
} as const;

async function persistVersionLeaveTypes(
  tx: Prisma.TransactionClient,
  organizationId: string,
  policyVersionId: string,
  items: z.infer<typeof policyLeaveTypeConfigSchema>[],
) {
  if (items.length === 0) return;

  const leaveTypeIds = items.map((i) => i.leaveTypeId);
  const validTypes = await tx.leaveType.findMany({
    where: { organizationId, id: { in: leaveTypeIds }, deletedAt: null },
    select: { id: true },
  });
  if (validTypes.length !== new Set(leaveTypeIds).size) {
    throw new BusinessRuleError('One or more leave types are invalid or belong to another organization');
  }

  for (const item of items) {
    const plt = await tx.leavePolicyLeaveType.create({
      data: {
        policyVersionId,
        leaveTypeId: item.leaveTypeId,
        annualEntitlement: item.annualEntitlement,
        minDuration: item.minDuration,
        maxDuration: item.maxDuration ?? null,
        maxConsecutiveDays: item.maxConsecutiveDays ?? null,
        advanceNoticeDays: item.advanceNoticeDays,
        bookingHorizonDays: item.bookingHorizonDays ?? null,
        probationEligible: item.probationEligible,
        maxNegativeBalance: item.maxNegativeBalance,
        backdateLimitDays: item.backdateLimitDays ?? null,
        sandwichRuleJson: item.sandwichRule as Prisma.InputJsonValue,
        approvalWorkflowId: item.approvalWorkflowId ?? null,
      },
    });

    await tx.leaveAccrualRule.create({
      data: {
        policyLeaveTypeId: plt.id,
        frequency: item.accrualRule.frequency,
        accrualDay: item.accrualRule.accrualDay ?? null,
        prorationMethod: item.accrualRule.prorationMethod,
        joiningCutoffDay: item.accrualRule.joiningCutoffDay ?? null,
        roundingMode: item.accrualRule.roundingMode,
      },
    });

    await tx.leaveCarryForwardRule.create({
      data: {
        policyLeaveTypeId: plt.id,
        enabled: item.carryForwardRule.enabled,
        maxCarryForwardDays: item.carryForwardRule.maxCarryForwardDays,
        expiryMonths: item.carryForwardRule.expiryMonths ?? null,
        expiryDateRule: item.carryForwardRule.expiryDateRule ?? null,
        consumptionPriority: item.carryForwardRule.consumptionPriority,
      },
    });

    await tx.leaveEncashmentRule.create({
      data: {
        policyLeaveTypeId: plt.id,
        enabled: item.encashmentRule.enabled,
        minBalanceToRetain: item.encashmentRule.minBalanceToRetain,
        maxEncashmentDays: item.encashmentRule.maxEncashmentDays,
        requiresHrApproval: item.encashmentRule.requiresHrApproval,
      },
    });

    if (item.entitlements?.length) {
      await tx.leaveEntitlement.createMany({
        data: item.entitlements.map((e) => ({
          organizationId,
          policyLeaveTypeId: plt.id,
          employmentTypeId: e.employmentTypeId ?? null,
          tenureMinMonths: e.tenureMinMonths ?? null,
          tenureMaxMonths: e.tenureMaxMonths ?? null,
          entitlementDays: e.entitlementDays,
        })),
      });
    }
  }
}

export async function listPolicies(organizationId: string) {
  return prisma.leavePolicy.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: {
      versions: {
        orderBy: { versionNumber: 'desc' },
        select: {
          id: true,
          versionNumber: true,
          status: true,
          effectiveFrom: true,
          effectiveTo: true,
          leaveYearType: true,
          pendingStrategy: true,
        },
      },
      _count: { select: { employees: true } },
    },
  });
}

export async function getPolicyDetail(organizationId: string, policyId: string) {
  const policy = await prisma.leavePolicy.findFirst({
    where: { id: policyId, organizationId, deletedAt: null },
    include: {
      versions: {
        orderBy: { versionNumber: 'desc' },
        include: versionInclude,
      },
      _count: { select: { employees: true } },
    },
  });
  if (!policy) throw new NotFoundError('Leave policy not found');
  return policy;
}

export async function createPolicy(
  auth: AuthContext,
  input: z.infer<typeof createPolicySchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.leavePolicy.findFirst({
    where: { organizationId: auth.organizationId, code: input.code },
  });
  if (existing) {
    throw new ConflictError(`Leave policy '${input.code}' already exists`, ERROR_CODES.DUPLICATE_RECORD);
  }

  return prisma.$transaction(async (tx) => {
    const policy = await tx.leavePolicy.create({
      data: {
        organizationId: auth.organizationId,
        name: input.name,
        code: input.code,
        description: input.description ?? null,
      },
    });

    if (input.initialVersion) {
      const iv = input.initialVersion;
      if (iv.effectiveTo && iv.effectiveTo < iv.effectiveFrom) {
        throw new BusinessRuleError('Policy version effectiveTo must be on or after effectiveFrom');
      }
      const version = await tx.leavePolicyVersion.create({
        data: {
          organizationId: auth.organizationId,
          policyId: policy.id,
          versionNumber: 1,
          effectiveFrom: iv.effectiveFrom,
          effectiveTo: iv.effectiveTo ?? null,
          leaveYearType: iv.leaveYearType,
          leaveYearStartMonth: iv.leaveYearStartMonth,
          pendingStrategy: iv.pendingStrategy,
          eligibilityRulesJson: iv.eligibilityRulesJson
            ? (iv.eligibilityRulesJson as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          status: input.activateImmediately ? PolicyVersionStatus.ACTIVE : PolicyVersionStatus.DRAFT,
        },
      });
      await persistVersionLeaveTypes(tx, auth.organizationId, version.id, iv.leaveTypes);
    }

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_CREATED',
      entityType: 'leave_policy',
      entityId: policy.id,
      newValues: { code: policy.code, name: policy.name },
      requestId: meta.requestId,
    });

    return tx.leavePolicy.findUnique({
      where: { id: policy.id },
      include: { versions: { include: versionInclude } },
    });
  });
}

export async function updatePolicy(
  auth: AuthContext,
  policyId: string,
  input: z.infer<typeof updatePolicySchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.leavePolicy.findFirst({
    where: { id: policyId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Leave policy not found');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.leavePolicy.update({
      where: { id: existing.id },
      data: input,
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_UPDATED',
      entityType: 'leave_policy',
      entityId: updated.id,
      oldValues: existing,
      newValues: updated,
      requestId: meta.requestId,
    });
    return updated;
  });
}

export async function createPolicyVersion(
  auth: AuthContext,
  policyId: string,
  input: z.infer<typeof policyVersionInputSchema>,
  meta: { requestId?: string },
) {
  const policy = await prisma.leavePolicy.findFirst({
    where: { id: policyId, organizationId: auth.organizationId, deletedAt: null },
    include: { versions: { orderBy: { versionNumber: 'desc' } } },
  });
  if (!policy) throw new NotFoundError('Leave policy not found');
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    throw new BusinessRuleError('effectiveTo must be on or after effectiveFrom');
  }

  const nextVersionNumber = (policy.versions[0]?.versionNumber ?? 0) + 1;

  return prisma.$transaction(async (tx) => {
    let leaveTypesPayload = input.leaveTypes;

    if (input.cloneFromVersionId && leaveTypesPayload.length === 0) {
      const sourceVersion = await tx.leavePolicyVersion.findFirst({
        where: { id: input.cloneFromVersionId, policyId: policy.id, organizationId: auth.organizationId },
        include: versionInclude,
      });
      if (!sourceVersion) throw new NotFoundError('Source policy version to clone was not found');
      leaveTypesPayload = sourceVersion.leaveTypes.map((lt) => ({
        leaveTypeId: lt.leaveTypeId,
        annualEntitlement: Number(lt.annualEntitlement),
        minDuration: Number(lt.minDuration),
        maxDuration: lt.maxDuration ? Number(lt.maxDuration) : null,
        maxConsecutiveDays: lt.maxConsecutiveDays,
        advanceNoticeDays: lt.advanceNoticeDays,
        bookingHorizonDays: lt.bookingHorizonDays,
        probationEligible: lt.probationEligible,
        maxNegativeBalance: Number(lt.maxNegativeBalance),
        backdateLimitDays: lt.backdateLimitDays,
        sandwichRule: (lt.sandwichRuleJson as { mode: 'DISABLED' }) ?? { mode: 'DISABLED' },
        approvalWorkflowId: lt.approvalWorkflowId,
        accrualRule: lt.accrualRule
          ? {
              frequency: lt.accrualRule.frequency,
              accrualDay: lt.accrualRule.accrualDay,
              prorationMethod: lt.accrualRule.prorationMethod,
              joiningCutoffDay: lt.accrualRule.joiningCutoffDay,
              roundingMode: lt.accrualRule.roundingMode,
            }
          : { frequency: 'MONTHLY', prorationMethod: 'DAILY_PRO_RATA', roundingMode: 'NEAREST_HALF' },
        carryForwardRule: lt.carryForwardRule
          ? {
              enabled: lt.carryForwardRule.enabled,
              maxCarryForwardDays: Number(lt.carryForwardRule.maxCarryForwardDays),
              expiryMonths: lt.carryForwardRule.expiryMonths,
              expiryDateRule: lt.carryForwardRule.expiryDateRule,
              consumptionPriority: lt.carryForwardRule.consumptionPriority,
            }
          : { enabled: false, maxCarryForwardDays: 0, consumptionPriority: 'CARRY_FORWARD_FIRST' },
        encashmentRule: lt.encashmentRule
          ? {
              enabled: lt.encashmentRule.enabled,
              minBalanceToRetain: Number(lt.encashmentRule.minBalanceToRetain),
              maxEncashmentDays: Number(lt.encashmentRule.maxEncashmentDays),
              requiresHrApproval: lt.encashmentRule.requiresHrApproval,
            }
          : { enabled: false, minBalanceToRetain: 0, maxEncashmentDays: 0, requiresHrApproval: true },
        entitlements: lt.entitlements.map((e) => ({
          employmentTypeId: e.employmentTypeId,
          tenureMinMonths: e.tenureMinMonths,
          tenureMaxMonths: e.tenureMaxMonths,
          entitlementDays: Number(e.entitlementDays),
        })),
      }));
    }

    const version = await tx.leavePolicyVersion.create({
      data: {
        organizationId: auth.organizationId,
        policyId: policy.id,
        versionNumber: nextVersionNumber,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
        leaveYearType: input.leaveYearType,
        leaveYearStartMonth: input.leaveYearStartMonth,
        pendingStrategy: input.pendingStrategy,
        eligibilityRulesJson: input.eligibilityRulesJson
          ? (input.eligibilityRulesJson as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        status: PolicyVersionStatus.DRAFT,
      },
    });

    await persistVersionLeaveTypes(tx, auth.organizationId, version.id, leaveTypesPayload);

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_VERSION_CREATED',
      entityType: 'leave_policy_version',
      entityId: version.id,
      newValues: { policyId: policy.id, versionNumber: nextVersionNumber, effectiveFrom: input.effectiveFrom },
      requestId: meta.requestId,
    });

    return tx.leavePolicyVersion.findUnique({ where: { id: version.id }, include: versionInclude });
  });
}

export async function updateDraftPolicyVersion(
  auth: AuthContext,
  policyId: string,
  versionId: string,
  input: z.infer<typeof policyVersionInputSchema>,
  meta: { requestId?: string },
) {
  const version = await prisma.leavePolicyVersion.findFirst({
    where: { id: versionId, policyId, organizationId: auth.organizationId },
  });
  if (!version) throw new NotFoundError('Policy version not found');
  if (version.status !== PolicyVersionStatus.DRAFT) {
    throw new ConflictError(
      'Only DRAFT policy versions can be edited; create a new version to preserve historical snapshots',
    );
  }
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    throw new BusinessRuleError('effectiveTo must be on or after effectiveFrom');
  }

  return prisma.$transaction(async (tx) => {
    await tx.leavePolicyLeaveType.deleteMany({ where: { policyVersionId: version.id } });
    await tx.leavePolicyVersion.update({
      where: { id: version.id },
      data: {
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
        leaveYearType: input.leaveYearType,
        leaveYearStartMonth: input.leaveYearStartMonth,
        pendingStrategy: input.pendingStrategy,
        eligibilityRulesJson: input.eligibilityRulesJson
          ? (input.eligibilityRulesJson as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
    await persistVersionLeaveTypes(tx, auth.organizationId, version.id, input.leaveTypes);

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_VERSION_UPDATED',
      entityType: 'leave_policy_version',
      entityId: version.id,
      requestId: meta.requestId,
    });

    return tx.leavePolicyVersion.findUnique({ where: { id: version.id }, include: versionInclude });
  });
}

export async function activatePolicyVersion(
  auth: AuthContext,
  policyId: string,
  versionId: string,
  meta: { requestId?: string },
) {
  const version = await prisma.leavePolicyVersion.findFirst({
    where: { id: versionId, policyId, organizationId: auth.organizationId },
  });
  if (!version) throw new NotFoundError('Policy version not found');
  if (version.status === PolicyVersionStatus.ACTIVE) {
    return version;
  }
  if (version.status === PolicyVersionStatus.ARCHIVED) {
    throw new ConflictError('Archived policy versions cannot be reactivated; clone into a new version instead');
  }

  return prisma.$transaction(async (tx) => {
    const priorActive = await tx.leavePolicyVersion.findMany({
      where: { policyId, organizationId: auth.organizationId, status: PolicyVersionStatus.ACTIVE },
    });

    for (const prev of priorActive) {
      if (prev.effectiveFrom < version.effectiveFrom) {
        // Close prior active window the day before new effectiveFrom, keeping historical lookup intact
        const dayBefore = new Date(version.effectiveFrom.getTime() - 24 * 60 * 60 * 1000);
        await tx.leavePolicyVersion.update({
          where: { id: prev.id },
          data: { effectiveTo: dayBefore, status: PolicyVersionStatus.ARCHIVED },
        });
      } else {
        await tx.leavePolicyVersion.update({
          where: { id: prev.id },
          data: { status: PolicyVersionStatus.ARCHIVED },
        });
      }
    }

    const activated = await tx.leavePolicyVersion.update({
      where: { id: version.id },
      data: { status: PolicyVersionStatus.ACTIVE },
      include: versionInclude,
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_VERSION_ACTIVATED',
      entityType: 'leave_policy_version',
      entityId: activated.id,
      newValues: { versionNumber: activated.versionNumber, effectiveFrom: activated.effectiveFrom },
      requestId: meta.requestId,
    });

    return activated;
  });
}

export async function assignPolicy(
  auth: AuthContext,
  policyId: string,
  input: z.infer<typeof assignPolicySchema>,
  meta: { requestId?: string },
) {
  const policy = await prisma.leavePolicy.findFirst({
    where: { id: policyId, organizationId: auth.organizationId, deletedAt: null, isActive: true },
  });
  if (!policy) throw new NotFoundError('Active leave policy not found');

  if (!input.employeeIds?.length && !input.departmentId && !input.locationId && !input.employmentTypeId) {
    throw new BusinessRuleError('Specify employeeIds, departmentId, locationId, or employmentTypeId');
  }

  const targetEmployees = await prisma.employeeProfile.findMany({
    where: {
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(input.employeeIds?.length ? { id: { in: input.employeeIds } } : {}),
      ...(input.departmentId ? { departmentId: input.departmentId } : {}),
      ...(input.locationId ? { locationId: input.locationId } : {}),
      ...(input.employmentTypeId ? { employmentTypeId: input.employmentTypeId } : {}),
    },
    select: { id: true },
  });

  if (targetEmployees.length === 0) {
    return { assignedCount: 0 };
  }

  const empIds = targetEmployees.map((e) => e.id);
  const dayBefore = new Date(input.effectiveFrom.getTime() - 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.employeeLeavePolicy.updateMany({
      where: {
        organizationId: auth.organizationId,
        employeeId: { in: empIds },
        effectiveTo: null,
      },
      data: { effectiveTo: dayBefore },
    });

    await tx.employeeLeavePolicy.createMany({
      data: empIds.map((employeeId) => ({
        organizationId: auth.organizationId,
        employeeId,
        policyId: policy.id,
        effectiveFrom: input.effectiveFrom,
        assignedById: auth.userId,
      })),
    });

    await tx.employeeProfile.updateMany({
      where: { id: { in: empIds }, organizationId: auth.organizationId },
      data: { leavePolicyId: policy.id },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_POLICY_ASSIGNED',
      entityType: 'leave_policy',
      entityId: policy.id,
      newValues: { assignedCount: empIds.length, effectiveFrom: input.effectiveFrom },
      requestId: meta.requestId,
    });
  });

  return { assignedCount: empIds.length };
}

export async function resolveVersionAtDate(organizationId: string, policyId: string, date: Date) {
  const policy = await getPolicyDetail(organizationId, policyId);
  const resolved = resolveEffectivePolicyVersion(policy.versions, date, true);
  if (!resolved) {
    throw new NotFoundError('No active or historical policy version covers the requested date');
  }
  return resolved;
}
