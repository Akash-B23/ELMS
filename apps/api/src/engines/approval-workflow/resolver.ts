import {
  AccountStatus,
  ApprovalMode,
  ApproverType,
  EmploymentStatus,
  Prisma,
  RelationshipType,
} from '@prisma/client';
import { SYSTEM_ROLES } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { BusinessRuleError } from '../../utils/errors.js';
import type {
  LeaveRoutingAttributes,
  StepCondition,
  WorkflowRoutingRules,
  WorkflowSnapshot,
  WorkflowStepSnapshot,
} from './types.js';

type DbClient = Prisma.TransactionClient | typeof prisma;

const INACTIVE_EMP_STATUSES: EmploymentStatus[] = [
  EmploymentStatus.TERMINATED,
  EmploymentStatus.RESIGNED,
  EmploymentStatus.SUSPENDED,
];

/**
 * Validates that assigning `proposedManagerId` as manager of `employeeId` does not create a cycle.
 */
export async function checkReportingCycle(
  db: DbClient,
  organizationId: string,
  employeeId: string,
  proposedManagerId: string,
): Promise<void> {
  if (employeeId === proposedManagerId) {
    throw new BusinessRuleError('An employee cannot report to themselves');
  }

  const visited = new Set<string>([employeeId]);
  const queue: string[] = [proposedManagerId];
  const today = new Date();

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) {
      throw new BusinessRuleError('Circular reporting relationship detected in management hierarchy');
    }
    visited.add(currentId);

    const relationships = await db.reportingRelationship.findMany({
      where: {
        organizationId,
        employeeId: currentId,
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
      select: { managerId: true },
    });

    for (const rel of relationships) {
      if (rel.managerId === employeeId) {
        throw new BusinessRuleError('Circular reporting relationship detected in management hierarchy');
      }
      if (!visited.has(rel.managerId)) {
        queue.push(rel.managerId);
      }
    }
  }
}

export function evaluateStepConditions(
  condition: StepCondition | null | undefined,
  attrs: LeaveRoutingAttributes,
): boolean {
  if (!condition) return true;
  if (condition.leaveTypeIds?.length && !condition.leaveTypeIds.includes(attrs.leaveTypeId)) {
    return false;
  }
  if (condition.departmentIds?.length && !condition.departmentIds.includes(attrs.departmentId)) {
    return false;
  }
  if (condition.locationIds?.length && !condition.locationIds.includes(attrs.locationId)) {
    return false;
  }
  if (
    condition.minDurationDays !== undefined &&
    condition.minDurationDays !== null &&
    attrs.requestedUnits < condition.minDurationDays
  ) {
    return false;
  }
  if (
    condition.maxDurationDays !== undefined &&
    condition.maxDurationDays !== null &&
    attrs.requestedUnits > condition.maxDurationDays
  ) {
    return false;
  }
  return true;
}

function matchesRoutingRules(
  rules: WorkflowRoutingRules | null | undefined,
  attrs: LeaveRoutingAttributes,
): { matched: boolean; score: number } {
  if (!rules) return { matched: true, score: 0 };
  let score = rules.priority ?? 0;

  if (rules.leaveTypeIds?.length) {
    if (!rules.leaveTypeIds.includes(attrs.leaveTypeId)) return { matched: false, score: 0 };
    score += 10;
  }
  if (rules.departmentIds?.length) {
    if (!rules.departmentIds.includes(attrs.departmentId)) return { matched: false, score: 0 };
    score += 10;
  }
  if (rules.locationIds?.length) {
    if (!rules.locationIds.includes(attrs.locationId)) return { matched: false, score: 0 };
    score += 10;
  }
  if (rules.minDays !== undefined && rules.minDays !== null) {
    if (attrs.requestedUnits < rules.minDays) return { matched: false, score: 0 };
    score += 5;
  }
  if (rules.maxDays !== undefined && rules.maxDays !== null) {
    if (attrs.requestedUnits > rules.maxDays) return { matched: false, score: 0 };
    score += 5;
  }

  return { matched: true, score };
}

export async function selectApprovalWorkflow(
  db: DbClient,
  organizationId: string,
  attrs: LeaveRoutingAttributes,
): Promise<WorkflowSnapshot> {
  let chosen: {
    id: string;
    code: string;
    name: string;
    routingRulesJson: unknown;
    steps: Array<{
      stepOrder: number;
      mode: ApprovalMode;
      approverType: ApproverType;
      approverRefId: string | null;
      conditionJson: unknown;
      slaHours: number | null;
      escalationTargetType: ApproverType | null;
      escalationTargetId: string | null;
      allowAutoApproveOnTimeout: boolean;
    }>;
  } | null = null;

  if (attrs.policyWorkflowId) {
    chosen = await db.approvalWorkflow.findFirst({
      where: {
        id: attrs.policyWorkflowId,
        organizationId,
        isActive: true,
        deletedAt: null,
      },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
      },
    });
  }

  if (!chosen) {
    const workflows = await db.approvalWorkflow.findMany({
      where: { organizationId, isActive: true, deletedAt: null },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });

    let bestScore = -1;
    for (const wf of workflows) {
      if (wf.steps.length === 0) continue;
      const rules = (wf.routingRulesJson ?? {}) as WorkflowRoutingRules;
      const hasRules =
        Boolean(rules.leaveTypeIds?.length) ||
        Boolean(rules.departmentIds?.length) ||
        Boolean(rules.locationIds?.length) ||
        (rules.minDays !== undefined && rules.minDays !== null) ||
        (rules.maxDays !== undefined && rules.maxDays !== null);

      const res = matchesRoutingRules(rules, attrs);
      if (!res.matched) continue;

      const effectiveScore = hasRules ? res.score + 100 : wf.isDefault ? 1 : 0;
      if (effectiveScore > bestScore) {
        bestScore = effectiveScore;
        chosen = wf;
      }
    }
  }

  if (!chosen || chosen.steps.length === 0) {
    return {
      workflowId: null,
      workflowCode: 'FALLBACK-MGR',
      workflowName: 'Default Reporting Manager Approval',
      routingRulesJson: null,
      steps: [
        {
          stepOrder: 1,
          mode: ApprovalMode.SEQUENTIAL,
          approverType: ApproverType.REPORTING_MANAGER,
          approverRefId: null,
          conditionJson: null,
          slaHours: 48,
          escalationTargetType: ApproverType.HR_ADMIN,
          escalationTargetId: null,
          allowAutoApproveOnTimeout: false,
        },
      ],
      snapshottedAt: new Date().toISOString(),
    };
  }

  const applicableSteps: WorkflowStepSnapshot[] = chosen.steps
    .filter((s) => evaluateStepConditions(s.conditionJson as StepCondition | null, attrs))
    .map((s) => ({
      stepOrder: s.stepOrder,
      mode: s.mode,
      approverType: s.approverType,
      approverRefId: s.approverRefId,
      conditionJson: (s.conditionJson as StepCondition | null) ?? null,
      slaHours: s.slaHours,
      escalationTargetType: s.escalationTargetType,
      escalationTargetId: s.escalationTargetId,
      allowAutoApproveOnTimeout: s.allowAutoApproveOnTimeout,
    }));

  if (applicableSteps.length === 0) {
    // If conditions filtered out every step, retain step 1 or fallback to REPORTING_MANAGER
    const first = chosen.steps[0]!;
    applicableSteps.push({
      stepOrder: first.stepOrder,
      mode: first.mode,
      approverType: first.approverType,
      approverRefId: first.approverRefId,
      conditionJson: null,
      slaHours: first.slaHours,
      escalationTargetType: first.escalationTargetType,
      escalationTargetId: first.escalationTargetId,
      allowAutoApproveOnTimeout: first.allowAutoApproveOnTimeout,
    });
  }

  return {
    workflowId: chosen.id,
    workflowCode: chosen.code,
    workflowName: chosen.name,
    routingRulesJson: (chosen.routingRulesJson as WorkflowRoutingRules | null) ?? null,
    steps: applicableSteps,
    snapshottedAt: new Date().toISOString(),
  };
}

async function findActiveUsersByRoleCode(
  db: DbClient,
  organizationId: string,
  roleCode: string,
  excludeUserId: string,
): Promise<string[]> {
  const userRoles = await db.userRole.findMany({
    where: {
      organizationId,
      role: { code: roleCode, organizationId },
      user: {
        id: { not: excludeUserId },
        status: AccountStatus.ACTIVE,
        deletedAt: null,
      },
    },
    select: { userId: true },
    orderBy: { createdAt: 'asc' },
  });
  return Array.from(new Set(userRoles.map((ur) => ur.userId)));
}

async function resolveFallbackAdminApprovers(
  db: DbClient,
  organizationId: string,
  excludeUserId: string,
): Promise<string[]> {
  const hrAdmins = await findActiveUsersByRoleCode(
    db,
    organizationId,
    SYSTEM_ROLES.HR_ADMIN,
    excludeUserId,
  );
  if (hrAdmins.length > 0) return [hrAdmins[0]!];

  const superAdmins = await findActiveUsersByRoleCode(
    db,
    organizationId,
    SYSTEM_ROLES.SUPER_ADMIN,
    excludeUserId,
  );
  if (superAdmins.length > 0) return [superAdmins[0]!];

  return [];
}

/**
 * Resolves active, non-self approver user IDs for a given approver type.
 * Strictly guards against self-approval and circular reporting chains.
 */
export async function resolveApproverUserIds(
  db: DbClient,
  organizationId: string,
  applicant: { id: string; userId: string; departmentId: string },
  approverType: ApproverType,
  approverRefId?: string | null,
): Promise<string[]> {
  const today = new Date();

  const isEmployeeActive = (emp: {
    deletedAt: Date | null;
    employmentStatus: EmploymentStatus;
    user: { id: string; status: AccountStatus; deletedAt: Date | null };
  }) =>
    !emp.deletedAt &&
    !INACTIVE_EMP_STATUSES.includes(emp.employmentStatus) &&
    emp.user.status === AccountStatus.ACTIVE &&
    !emp.user.deletedAt;

  if (
    approverType === ApproverType.REPORTING_MANAGER ||
    approverType === ApproverType.SECONDARY_MANAGER
  ) {
    const relType =
      approverType === ApproverType.SECONDARY_MANAGER
        ? RelationshipType.SECONDARY
        : RelationshipType.PRIMARY;

    const visited = new Set<string>([applicant.id]);
    let currentEmployeeId = applicant.id;
    let firstPass = true;

    while (visited.size < 50) {
      const rel = await db.reportingRelationship.findFirst({
        where: {
          organizationId,
          employeeId: currentEmployeeId,
          relationshipType: firstPass ? relType : RelationshipType.PRIMARY,
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
        },
        orderBy: { effectiveFrom: 'desc' },
        include: {
          manager: {
            include: {
              user: { select: { id: true, status: true, deletedAt: true } },
            },
          },
        },
      });
      firstPass = false;

      if (!rel) break;
      if (visited.has(rel.managerId)) {
        // Cycle guard at runtime
        break;
      }
      visited.add(rel.managerId);

      const mgr = rel.manager;
      if (isEmployeeActive(mgr) && mgr.user.id !== applicant.userId) {
        return [mgr.user.id];
      }

      // Skip inactive or self manager and walk up reporting chain
      currentEmployeeId = mgr.id;
    }

    // Fallback to HR Admin / Super Admin if reporting chain has no active non-self approver
    const fallback = await resolveFallbackAdminApprovers(db, organizationId, applicant.userId);
    if (fallback.length === 0) {
      throw new BusinessRuleError(
        'Self-approval is prohibited and no active alternative approver could be resolved',
      );
    }
    return fallback;
  }

  if (approverType === ApproverType.DEPARTMENT_HEAD) {
    const dept = await db.department.findFirst({
      where: { id: applicant.departmentId, organizationId, deletedAt: null },
      select: { headEmployeeId: true },
    });
    if (dept?.headEmployeeId) {
      const head = await db.employeeProfile.findFirst({
        where: { id: dept.headEmployeeId, organizationId, deletedAt: null },
        include: { user: { select: { id: true, status: true, deletedAt: true } } },
      });
      if (head && isEmployeeActive(head) && head.user.id !== applicant.userId) {
        return [head.user.id];
      }
    }
    // Fallback to reporting manager -> HR Admin
    return resolveApproverUserIds(
      db,
      organizationId,
      applicant,
      ApproverType.REPORTING_MANAGER,
      null,
    );
  }

  if (approverType === ApproverType.HR_ADMIN) {
    const hrUsers = await findActiveUsersByRoleCode(
      db,
      organizationId,
      SYSTEM_ROLES.HR_ADMIN,
      applicant.userId,
    );
    if (hrUsers.length > 0) return [hrUsers[0]!];
    const fallback = await resolveFallbackAdminApprovers(db, organizationId, applicant.userId);
    if (fallback.length === 0) {
      throw new BusinessRuleError('No active HR or Admin approver is available in this organization');
    }
    return fallback;
  }

  if (approverType === ApproverType.SPECIFIC_USER) {
    if (approverRefId && approverRefId !== applicant.userId) {
      const user = await db.user.findFirst({
        where: {
          id: approverRefId,
          organizationId,
          status: AccountStatus.ACTIVE,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (user) return [user.id];
    }
    const fallback = await resolveFallbackAdminApprovers(db, organizationId, applicant.userId);
    if (fallback.length === 0) {
      throw new BusinessRuleError('Specified approver is unavailable and self-approval is prohibited');
    }
    return fallback;
  }

  if (approverType === ApproverType.ROLE && approverRefId) {
    const roleUsers = await db.userRole.findMany({
      where: {
        organizationId,
        roleId: approverRefId,
        user: {
          id: { not: applicant.userId },
          status: AccountStatus.ACTIVE,
          deletedAt: null,
        },
      },
      select: { userId: true },
      orderBy: { createdAt: 'asc' },
    });
    const ids = Array.from(new Set(roleUsers.map((r) => r.userId)));
    if (ids.length > 0) return [ids[0]!];

    const fallback = await resolveFallbackAdminApprovers(db, organizationId, applicant.userId);
    if (fallback.length === 0) {
      throw new BusinessRuleError('No active non-self approver found for configured role');
    }
    return fallback;
  }

  const fallback = await resolveFallbackAdminApprovers(db, organizationId, applicant.userId);
  if (fallback.length === 0) {
    throw new BusinessRuleError('Unable to resolve a valid non-self approver');
  }
  return fallback;
}

export async function resolveDelegatedApprover(
  db: DbClient,
  organizationId: string,
  approverUserId: string,
  applicantUserId: string,
  leaveTypeId: string,
  asOfDate: Date = new Date(),
): Promise<{ assignedApproverId: string; delegatedFromId: string | null }> {
  const dateOnly = new Date(Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate()));

  const delegations = await db.approvalDelegation.findMany({
    where: {
      organizationId,
      delegatorId: approverUserId,
      isActive: true,
      startDate: { lte: dateOnly },
      endDate: { gte: dateOnly },
      delegate: {
        id: { not: applicantUserId },
        status: AccountStatus.ACTIVE,
        deletedAt: null,
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  for (const del of delegations) {
    const scope = del.scopeJson as { leaveTypeIds?: string[] } | null;
    if (scope?.leaveTypeIds?.length && !scope.leaveTypeIds.includes(leaveTypeId)) {
      continue;
    }
    return {
      assignedApproverId: del.delegateId,
      delegatedFromId: approverUserId,
    };
  }

  return {
    assignedApproverId: approverUserId,
    delegatedFromId: null,
  };
}
