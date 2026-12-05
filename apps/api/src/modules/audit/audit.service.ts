import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma.js';

export interface AuditEntryInput {
  organizationId: string;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: unknown;
  newValues?: unknown;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

export async function recordAuditLog(db: DbClient, input: AuditEntryInput): Promise<void> {
  await db.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      oldValuesJson: input.oldValues !== undefined ? (input.oldValues as Prisma.InputJsonValue) : undefined,
      newValuesJson: input.newValues !== undefined ? (input.newValues as Prisma.InputJsonValue) : undefined,
      reason: input.reason ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      requestId: input.requestId ?? null,
    },
  });
}
