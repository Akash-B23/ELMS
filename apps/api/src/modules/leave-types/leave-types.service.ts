import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '@elms/shared';
import type { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { DEFAULT_LEAVE_TYPES } from './leave-types.defaults.js';
import type {
  createLeaveTypeSchema,
  listLeaveTypesQuerySchema,
  updateLeaveTypeSchema,
} from './leave-types.schema.js';

export async function listLeaveTypes(
  organizationId: string,
  query: z.infer<typeof listLeaveTypesQuerySchema>,
) {
  const where: Prisma.LeaveTypeWhereInput = {
    organizationId,
    deletedAt: null,
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.leaveType.findMany({
      where,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    prisma.leaveType.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
}

export async function createLeaveType(
  auth: AuthContext,
  input: z.infer<typeof createLeaveTypeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const existing = await prisma.leaveType.findFirst({
    where: { organizationId: auth.organizationId, code: input.code },
  });
  if (existing) {
    throw new ConflictError(`Leave type code '${input.code}' already exists`, ERROR_CODES.DUPLICATE_RECORD);
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.leaveType.create({
      data: {
        organizationId: auth.organizationId,
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        displayColor: input.displayColor,
        category: input.category,
        isPaid: input.isPaid,
        isActive: input.isActive,
        allowHalfDay: input.allowHalfDay,
        allowHourly: input.allowHourly,
        allowNegativeBalance: input.allowNegativeBalance,
        allowBackdated: input.allowBackdated,
        attachmentRequired: input.attachmentRequired,
        attachmentThresholdDays: input.attachmentThresholdDays ?? null,
        eligibilityJson: input.eligibilityJson ? (input.eligibilityJson as Prisma.InputJsonValue) : Prisma.JsonNull,
        effectiveFrom: input.effectiveFrom ?? new Date(),
        effectiveTo: input.effectiveTo ?? null,
      },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_TYPE_CREATED',
      entityType: 'leave_type',
      entityId: created.id,
      newValues: created,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return created;
  });
}

export async function updateLeaveType(
  auth: AuthContext,
  id: string,
  input: z.infer<typeof updateLeaveTypeSchema>,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const existing = await prisma.leaveType.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Leave type not found');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.leaveType.update({
      where: { id: existing.id },
      data: {
        ...input,
        eligibilityJson:
          input.eligibilityJson === undefined
            ? undefined
            : input.eligibilityJson === null
              ? Prisma.JsonNull
              : (input.eligibilityJson as Prisma.InputJsonValue),
      },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'LEAVE_TYPE_UPDATED',
      entityType: 'leave_type',
      entityId: updated.id,
      oldValues: existing,
      newValues: updated,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  });
}

export async function toggleLeaveTypeStatus(
  auth: AuthContext,
  id: string,
  isActive: boolean,
  reason: string | undefined,
  meta: { ipAddress?: string; userAgent?: string; requestId?: string },
) {
  const existing = await prisma.leaveType.findFirst({
    where: { id, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Leave type not found');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.leaveType.update({
      where: { id: existing.id },
      data: { isActive },
    });
    await recordAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: isActive ? 'LEAVE_TYPE_ACTIVATED' : 'LEAVE_TYPE_DEACTIVATED',
      entityType: 'leave_type',
      entityId: updated.id,
      oldValues: { isActive: existing.isActive },
      newValues: { isActive: updated.isActive },
      reason: reason ?? null,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return updated;
  });
}

export async function seedDefaultLeaveTypes(auth: AuthContext) {
  const createdCodes: string[] = [];
  await prisma.$transaction(async (tx) => {
    for (const tpl of DEFAULT_LEAVE_TYPES) {
      const existing = await tx.leaveType.findFirst({
        where: { organizationId: auth.organizationId, code: tpl.code },
      });
      if (!existing) {
        await tx.leaveType.create({
          data: {
            organizationId: auth.organizationId,
            ...tpl,
            effectiveFrom: new Date('2026-01-01'),
          },
        });
        createdCodes.push(tpl.code);
      }
    }
    if (createdCodes.length > 0) {
      await recordAuditLog(tx, {
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'LEAVE_TYPES_DEFAULTS_SEEDED',
        entityType: 'leave_type',
        entityId: auth.organizationId,
        newValues: { createdCodes },
      });
    }
  });
  return { addedCount: createdCodes.length, createdCodes };
}
