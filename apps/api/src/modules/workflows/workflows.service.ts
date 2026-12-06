import { ApproverType, Prisma } from '@prisma/client';
import { ERROR_CODES } from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../audit/audit.service.js';
import type {
  createWorkflowSchema,
  updateWorkflowSchema,
  workflowStepInputSchema,
} from './workflows.schema.js';

async function validateStepReferences(
  tx: Prisma.TransactionClient,
  organizationId: string,
  steps: z.infer<typeof workflowStepInputSchema>[],
) {
  for (const step of steps) {
    if (step.approverType === ApproverType.SPECIFIC_USER) {
      if (!step.approverRefId) {
        throw new BusinessRuleError(`Step ${step.stepOrder}: approverRefId is required for SPECIFIC_USER`);
      }
      const user = await tx.user.findFirst({
        where: { id: step.approverRefId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!user) {
        throw new BusinessRuleError(`Step ${step.stepOrder}: specified user not found in organization`);
      }
    }
    if (step.approverType === ApproverType.ROLE) {
      if (!step.approverRefId) {
        throw new BusinessRuleError(`Step ${step.stepOrder}: approverRefId is required for ROLE`);
      }
      const role = await tx.role.findFirst({
        where: { id: step.approverRefId, organizationId },
        select: { id: true },
      });
      if (!role) {
        throw new BusinessRuleError(`Step ${step.stepOrder}: specified role not found in organization`);
      }
    }
    if (step.escalationTargetType === ApproverType.SPECIFIC_USER && step.escalationTargetId) {
      const user = await tx.user.findFirst({
        where: { id: step.escalationTargetId, organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!user) {
        throw new BusinessRuleError(`Step ${step.stepOrder}: escalation target user not found in organization`);
      }
    }
    if (step.escalationTargetType === ApproverType.ROLE && step.escalationTargetId) {
      const role = await tx.role.findFirst({
        where: { id: step.escalationTargetId, organizationId },
        select: { id: true },
      });
      if (!role) {
        throw new BusinessRuleError(`Step ${step.stepOrder}: escalation target role not found in organization`);
      }
    }
  }
}

export async function listWorkflows(organizationId: string) {
  return prisma.approvalWorkflow.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: [{ isDefault: 'desc' }, { isActive: 'desc' }, { name: 'asc' }],
    include: {
      steps: { orderBy: [{ stepOrder: 'asc' }, { approverType: 'asc' }] },
      _count: { select: { policyLeaveTypes: true } },
    },
  });
}

export async function getWorkflowDetail(organizationId: string, workflowId: string) {
  const workflow = await prisma.approvalWorkflow.findFirst({
    where: { id: workflowId, organizationId, deletedAt: null },
    include: {
      steps: { orderBy: [{ stepOrder: 'asc' }, { approverType: 'asc' }] },
      _count: { select: { policyLeaveTypes: true } },
    },
  });
  if (!workflow) throw new NotFoundError('Approval workflow not found');
  return workflow;
}

export async function createWorkflow(
  auth: AuthContext,
  input: z.infer<typeof createWorkflowSchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.approvalWorkflow.findFirst({
    where: { organizationId: auth.organizationId, code: input.code },
  });
  if (existing) {
    throw new ConflictError(
      `Approval workflow '${input.code}' already exists`,
      ERROR_CODES.DUPLICATE_RECORD,
    );
  }

  return prisma.$transaction(async (tx) => {
    await validateStepReferences(tx, auth.organizationId, input.steps);

    if (input.isDefault) {
      await tx.approvalWorkflow.updateMany({
        where: { organizationId: auth.organizationId, isDefault: true },
        data: { isDefault: false },
      });
    }

    const created = await tx.approvalWorkflow.create({
      data: {
        organizationId: auth.organizationId,
        name: input.name,
        code: input.code,
        description: input.description ?? null,
        routingRulesJson: input.routingRulesJson as Prisma.InputJsonValue,
        isDefault: input.isDefault,
        isActive: input.isActive,
        steps: {
          create: input.steps.map((s) => ({
            stepOrder: s.stepOrder,
            mode: s.mode,
            approverType: s.approverType,
            approverRefId: s.approverRefId ?? null,
            conditionJson: s.conditionJson ? (s.conditionJson as Prisma.InputJsonValue) : Prisma.JsonNull,
            slaHours: s.slaHours ?? null,
            escalationTargetType: s.escalationTargetType ?? null,
            escalationTargetId: s.escalationTargetId ?? null,
            allowAutoApproveOnTimeout: s.allowAutoApproveOnTimeout,
          })),
        },
      },
      include: {
        steps: { orderBy: [{ stepOrder: 'asc' }] },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPROVAL_WORKFLOW_CREATED',
      entityType: 'approval_workflow',
      entityId: created.id,
      newValues: { code: created.code, name: created.name, stepCount: created.steps.length },
      requestId: meta.requestId,
    });

    return created;
  });
}

export async function updateWorkflow(
  auth: AuthContext,
  workflowId: string,
  input: z.infer<typeof updateWorkflowSchema>,
  meta: { requestId?: string },
) {
  const existing = await prisma.approvalWorkflow.findFirst({
    where: { id: workflowId, organizationId: auth.organizationId, deletedAt: null },
    include: { steps: true },
  });
  if (!existing) throw new NotFoundError('Approval workflow not found');

  return prisma.$transaction(async (tx) => {
    if (input.steps) {
      await validateStepReferences(tx, auth.organizationId, input.steps);
      await tx.approvalWorkflowStep.deleteMany({ where: { workflowId: existing.id } });
    }

    if (input.isDefault) {
      await tx.approvalWorkflow.updateMany({
        where: { organizationId: auth.organizationId, isDefault: true, id: { not: existing.id } },
        data: { isDefault: false },
      });
    }

    const updated = await tx.approvalWorkflow.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.routingRulesJson !== undefined
          ? { routingRulesJson: input.routingRulesJson as Prisma.InputJsonValue }
          : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.steps
          ? {
              steps: {
                create: input.steps.map((s) => ({
                  stepOrder: s.stepOrder,
                  mode: s.mode,
                  approverType: s.approverType,
                  approverRefId: s.approverRefId ?? null,
                  conditionJson: s.conditionJson
                    ? (s.conditionJson as Prisma.InputJsonValue)
                    : Prisma.JsonNull,
                  slaHours: s.slaHours ?? null,
                  escalationTargetType: s.escalationTargetType ?? null,
                  escalationTargetId: s.escalationTargetId ?? null,
                  allowAutoApproveOnTimeout: s.allowAutoApproveOnTimeout,
                })),
              },
            }
          : {}),
      },
      include: {
        steps: { orderBy: [{ stepOrder: 'asc' }] },
      },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPROVAL_WORKFLOW_UPDATED',
      entityType: 'approval_workflow',
      entityId: updated.id,
      oldValues: { name: existing.name, isActive: existing.isActive, stepCount: existing.steps.length },
      newValues: { name: updated.name, isActive: updated.isActive, stepCount: updated.steps.length },
      requestId: meta.requestId,
    });

    return updated;
  });
}

export async function toggleWorkflowStatus(
  auth: AuthContext,
  workflowId: string,
  isActive: boolean,
  meta: { requestId?: string },
) {
  const existing = await prisma.approvalWorkflow.findFirst({
    where: { id: workflowId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Approval workflow not found');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.approvalWorkflow.update({
      where: { id: existing.id },
      data: { isActive },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    });

    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'APPROVAL_WORKFLOW_STATUS_UPDATED',
      entityType: 'approval_workflow',
      entityId: updated.id,
      oldValues: { isActive: existing.isActive },
      newValues: { isActive },
      requestId: meta.requestId,
    });

    return updated;
  });
}
