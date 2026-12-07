import { LedgerTxType, Prisma } from '@prisma/client';
import { ERROR_CODES, type PendingStrategy } from '@elms/shared';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../utils/errors.js';

function toMilli(val: Prisma.Decimal | number | string): number {
  return Math.round(Number(val) * 1000);
}

function fromMilli(milli: number): number {
  return Math.round(milli) / 1000;
}

export interface LockedBalanceAccount {
  id: string;
  organizationId: string;
  employeeId: string;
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
  version: number;
}

interface RawBalanceRow {
  id: string;
  organization_id: string;
  employee_id: string;
  leave_type_id: string;
  leave_year: number;
  opening_balance: string | number;
  accrued: string | number;
  carry_forward: string | number;
  adjusted: string | number;
  pending_reserved: string | number;
  consumed: string | number;
  expired: string | number;
  encashed: string | number;
  available_balance: string | number;
  version: number;
}

function mapRawRow(row: RawBalanceRow): LockedBalanceAccount {
  return {
    id: row.id,
    organizationId: row.organization_id,
    employeeId: row.employee_id,
    leaveTypeId: row.leave_type_id,
    leaveYear: row.leave_year,
    openingBalance: Number(row.opening_balance),
    accrued: Number(row.accrued),
    carryForward: Number(row.carry_forward),
    adjusted: Number(row.adjusted),
    pendingReserved: Number(row.pending_reserved),
    consumed: Number(row.consumed),
    expired: Number(row.expired),
    encashed: Number(row.encashed),
    availableBalance: Number(row.available_balance),
    version: row.version,
  };
}

/**
 * Ensures the LeaveBalanceAccount row exists and acquires a PostgreSQL FOR UPDATE row lock.
 * Must be called inside prisma.$transaction.
 */
export async function ensureAndLockBalanceAccount(
  tx: Prisma.TransactionClient,
  organizationId: string,
  employeeId: string,
  leaveTypeId: string,
  leaveYear: number,
): Promise<LockedBalanceAccount> {
  await tx.$executeRaw`
    INSERT INTO leave_balance_accounts (
      id, organization_id, employee_id, leave_type_id, leave_year, updated_at
    )
    VALUES (
      gen_random_uuid(), ${organizationId}::uuid, ${employeeId}::uuid, ${leaveTypeId}::uuid, ${leaveYear}, NOW()
    )
    ON CONFLICT (organization_id, employee_id, leave_type_id, leave_year) DO NOTHING
  `;

  const rows = await tx.$queryRaw<RawBalanceRow[]>`
    SELECT * FROM leave_balance_accounts
    WHERE organization_id = ${organizationId}::uuid
      AND employee_id = ${employeeId}::uuid
      AND leave_type_id = ${leaveTypeId}::uuid
      AND leave_year = ${leaveYear}
    FOR UPDATE
  `;

  const row = rows[0];
  if (!row) {
    throw new NotFoundError('Unable to lock leave balance account');
  }

  return mapRawRow(row);
}

export interface PostLedgerTxInput {
  organizationId: string;
  employeeId: string;
  leaveTypeId: string;
  leaveYear: number;
  leaveApplicationId?: string | null;
  txType: LedgerTxType;
  amount: number;
  idempotencyKey: string;
  periodKey?: string | null;
  reversedTransactionId?: string | null;
  reason: string;
  actorId?: string | null;
  maxNegativeBalance?: number;
}

export async function postLedgerTransaction(
  tx: Prisma.TransactionClient,
  input: PostLedgerTxInput,
) {
  const existingByKey = await tx.leaveBalanceTransaction.findUnique({
    where: {
      organizationId_idempotencyKey: {
        organizationId: input.organizationId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
  if (existingByKey) {
    return { transaction: existingByKey, replayed: true };
  }

  if (input.periodKey) {
    const existingPeriod = await tx.leaveBalanceTransaction.findFirst({
      where: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        leaveTypeId: input.leaveTypeId,
        txType: input.txType,
        periodKey: input.periodKey,
      },
    });
    if (existingPeriod) {
      return { transaction: existingPeriod, replayed: true };
    }
  }

  const amountMilli = toMilli(input.amount);
  if (input.txType !== LedgerTxType.ADJUSTMENT && input.txType !== LedgerTxType.REVERSAL && amountMilli < 0) {
    throw new BusinessRuleError(`Ledger transaction ${input.txType} requires a non-negative amount`);
  }

  const account = await ensureAndLockBalanceAccount(
    tx,
    input.organizationId,
    input.employeeId,
    input.leaveTypeId,
    input.leaveYear,
  );

  let openingMilli = toMilli(account.openingBalance);
  let accruedMilli = toMilli(account.accrued);
  let carryMilli = toMilli(account.carryForward);
  let adjustedMilli = toMilli(account.adjusted);
  let reservedMilli = toMilli(account.pendingReserved);
  let consumedMilli = toMilli(account.consumed);
  let expiredMilli = toMilli(account.expired);
  let encashedMilli = toMilli(account.encashed);

  const computeAvailableMilli = () =>
    openingMilli +
    accruedMilli +
    carryMilli +
    adjustedMilli -
    reservedMilli -
    consumedMilli -
    expiredMilli -
    encashedMilli;

  const maxNegMilli = toMilli(input.maxNegativeBalance ?? 0);

  switch (input.txType) {
    case LedgerTxType.OPENING:
      openingMilli += amountMilli;
      break;
    case LedgerTxType.ACCRUAL:
      accruedMilli += amountMilli;
      break;
    case LedgerTxType.CARRY_FORWARD:
      carryMilli += amountMilli;
      break;
    case LedgerTxType.ADJUSTMENT:
      adjustedMilli += amountMilli;
      if (computeAvailableMilli() < -maxNegMilli) {
        throw new BusinessRuleError('Adjustment would reduce available balance below permitted limit');
      }
      break;
    case LedgerTxType.RESERVE: {
      const nextAvail = computeAvailableMilli() - amountMilli;
      if (nextAvail < -maxNegMilli) {
        throw new BusinessRuleError(
          `Insufficient available balance (${fromMilli(computeAvailableMilli()).toFixed(3)}) to reserve ${fromMilli(amountMilli).toFixed(3)} day(s).`,
        );
      }
      reservedMilli += amountMilli;
      break;
    }
    case LedgerTxType.RELEASE: {
      if (reservedMilli < amountMilli) {
        throw new BusinessRuleError(
          `Cannot release ${fromMilli(amountMilli).toFixed(3)} day(s); only ${fromMilli(reservedMilli).toFixed(3)} reserved.`,
        );
      }
      reservedMilli -= amountMilli;
      break;
    }
    case LedgerTxType.CONSUME: {
      const nextAvail = computeAvailableMilli() - amountMilli;
      if (nextAvail < -maxNegMilli) {
        throw new BusinessRuleError(
          `Insufficient available balance (${fromMilli(computeAvailableMilli()).toFixed(3)}) to consume ${fromMilli(amountMilli).toFixed(3)} day(s).`,
        );
      }
      consumedMilli += amountMilli;
      break;
    }
    case LedgerTxType.EXPIRY:
      expiredMilli += amountMilli;
      break;
    case LedgerTxType.ENCASHMENT: {
      const nextAvail = computeAvailableMilli() - amountMilli;
      if (nextAvail < 0) {
        throw new BusinessRuleError('Insufficient balance for encashment');
      }
      encashedMilli += amountMilli;
      break;
    }
    case LedgerTxType.REVERSAL: {
      if (!input.reversedTransactionId) {
        throw new BusinessRuleError('REVERSAL transaction requires reversedTransactionId');
      }
      const targetTx = await tx.leaveBalanceTransaction.findFirst({
        where: { id: input.reversedTransactionId, organizationId: input.organizationId },
      });
      if (!targetTx) {
        throw new NotFoundError('Target transaction to reverse not found');
      }
      if (targetTx.balanceAccountId !== account.id) {
        throw new BusinessRuleError('Reversed transaction belongs to a different balance account');
      }
      const alreadyReversed = await tx.leaveBalanceTransaction.findFirst({
        where: { organizationId: input.organizationId, reversedTransactionId: targetTx.id },
      });
      if (alreadyReversed) {
        throw new ConflictError('Transaction has already been reversed', ERROR_CODES.CONFLICT);
      }

      const revMilli = toMilli(targetTx.amount);
      switch (targetTx.txType) {
        case LedgerTxType.OPENING:
          openingMilli -= revMilli;
          break;
        case LedgerTxType.ACCRUAL:
          accruedMilli -= revMilli;
          break;
        case LedgerTxType.CARRY_FORWARD:
          carryMilli -= revMilli;
          break;
        case LedgerTxType.ADJUSTMENT:
          adjustedMilli -= revMilli;
          break;
        case LedgerTxType.RESERVE:
          reservedMilli = Math.max(0, reservedMilli - revMilli);
          break;
        case LedgerTxType.RELEASE:
          reservedMilli += revMilli;
          break;
        case LedgerTxType.CONSUME:
          consumedMilli = Math.max(0, consumedMilli - revMilli);
          break;
        case LedgerTxType.EXPIRY:
          expiredMilli = Math.max(0, expiredMilli - revMilli);
          break;
        case LedgerTxType.ENCASHMENT:
          encashedMilli = Math.max(0, encashedMilli - revMilli);
          break;
        case LedgerTxType.REVERSAL:
          throw new BusinessRuleError('Cannot reverse a REVERSAL transaction directly');
      }
      break;
    }
  }

  const availableMilli = computeAvailableMilli();
  const availableAfter = fromMilli(availableMilli);

  await tx.leaveBalanceAccount.update({
    where: { id: account.id },
    data: {
      openingBalance: fromMilli(openingMilli),
      accrued: fromMilli(accruedMilli),
      carryForward: fromMilli(carryMilli),
      adjusted: fromMilli(adjustedMilli),
      pendingReserved: fromMilli(reservedMilli),
      consumed: fromMilli(consumedMilli),
      expired: fromMilli(expiredMilli),
      encashed: fromMilli(encashedMilli),
      availableBalance: availableAfter,
      version: { increment: 1 },
    },
  });

  const createdTx = await tx.leaveBalanceTransaction.create({
    data: {
      organizationId: input.organizationId,
      balanceAccountId: account.id,
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      leaveApplicationId: input.leaveApplicationId ?? null,
      txType: input.txType,
      amount: fromMilli(amountMilli),
      balanceAfter: availableAfter,
      periodKey: input.periodKey ?? null,
      idempotencyKey: input.idempotencyKey,
      reversedTransactionId: input.reversedTransactionId ?? null,
      reason: input.reason,
      actorId: input.actorId ?? null,
    },
  });

  return { transaction: createdTx, replayed: false };
}

export async function reserveBalanceOnSubmit(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    employeeId: string;
    leaveTypeId: string;
    leaveYear: number;
    leaveApplicationId: string;
    amount: number;
    pendingStrategy: PendingStrategy;
    maxNegativeBalance: number;
    idempotencyKey: string;
    actorId: string;
    referenceNumber: string;
  },
) {
  if (params.amount <= 0 || params.pendingStrategy !== 'RESERVE_ON_SUBMIT') {
    return null;
  }

  return postLedgerTransaction(tx, {
    organizationId: params.organizationId,
    employeeId: params.employeeId,
    leaveTypeId: params.leaveTypeId,
    leaveYear: params.leaveYear,
    leaveApplicationId: params.leaveApplicationId,
    txType: LedgerTxType.RESERVE,
    amount: params.amount,
    idempotencyKey: `reserve:${params.idempotencyKey}`,
    reason: `Reserved balance on submission of ${params.referenceNumber}`,
    actorId: params.actorId,
    maxNegativeBalance: params.maxNegativeBalance,
  });
}

export async function releaseReservedBalance(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    employeeId: string;
    leaveTypeId: string;
    leaveYear: number;
    leaveApplicationId: string;
    amount: number;
    idempotencyKey: string;
    actorId: string;
    reason: string;
  },
) {
  if (params.amount <= 0) return null;

  return postLedgerTransaction(tx, {
    organizationId: params.organizationId,
    employeeId: params.employeeId,
    leaveTypeId: params.leaveTypeId,
    leaveYear: params.leaveYear,
    leaveApplicationId: params.leaveApplicationId,
    txType: LedgerTxType.RELEASE,
    amount: params.amount,
    idempotencyKey: params.idempotencyKey,
    reason: params.reason,
    actorId: params.actorId,
  });
}

export async function consumeBalanceOnApproval(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    employeeId: string;
    leaveTypeId: string;
    leaveYear: number;
    leaveApplicationId: string;
    amount: number;
    pendingStrategy: PendingStrategy;
    maxNegativeBalance: number;
    idempotencyKey: string;
    actorId: string;
    referenceNumber: string;
  },
) {
  if (params.amount <= 0) return null;

  if (params.pendingStrategy === 'RESERVE_ON_SUBMIT') {
    await postLedgerTransaction(tx, {
      organizationId: params.organizationId,
      employeeId: params.employeeId,
      leaveTypeId: params.leaveTypeId,
      leaveYear: params.leaveYear,
      leaveApplicationId: params.leaveApplicationId,
      txType: LedgerTxType.RELEASE,
      amount: params.amount,
      idempotencyKey: `approve-release:${params.idempotencyKey}`,
      reason: `Release reservation for approved leave ${params.referenceNumber}`,
      actorId: params.actorId,
    });
  }

  return postLedgerTransaction(tx, {
    organizationId: params.organizationId,
    employeeId: params.employeeId,
    leaveTypeId: params.leaveTypeId,
    leaveYear: params.leaveYear,
    leaveApplicationId: params.leaveApplicationId,
    txType: LedgerTxType.CONSUME,
    amount: params.amount,
    idempotencyKey: `approve-consume:${params.idempotencyKey}`,
    reason: `Consume balance for approved leave ${params.referenceNumber}`,
    actorId: params.actorId,
    maxNegativeBalance: params.maxNegativeBalance,
  });
}

/**
 * Reverses any unreversed CONSUME ledger transactions for a leave application
 * by appending REVERSAL entries (never mutating or deleting historical rows).
 */
export async function reverseLeaveConsumption(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    leaveApplicationId: string;
    actorId: string;
    idempotencyKey: string;
    reason: string;
  },
) {
  const consumeTxs = await tx.leaveBalanceTransaction.findMany({
    where: {
      organizationId: params.organizationId,
      leaveApplicationId: params.leaveApplicationId,
      txType: LedgerTxType.CONSUME,
    },
    include: {
      balanceAccount: { select: { leaveYear: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  if (consumeTxs.length === 0) return [];

  const reversals = [];
  for (const consumeTx of consumeTxs) {
    const existingReversal = await tx.leaveBalanceTransaction.findFirst({
      where: {
        organizationId: params.organizationId,
        reversedTransactionId: consumeTx.id,
      },
    });
    if (existingReversal) continue;

    const res = await postLedgerTransaction(tx, {
      organizationId: params.organizationId,
      employeeId: consumeTx.employeeId,
      leaveTypeId: consumeTx.leaveTypeId,
      leaveYear: consumeTx.balanceAccount.leaveYear,
      leaveApplicationId: params.leaveApplicationId,
      txType: LedgerTxType.REVERSAL,
      amount: Number(consumeTx.amount),
      reversedTransactionId: consumeTx.id,
      idempotencyKey: `reverse-consume:${consumeTx.id}:${params.idempotencyKey}`,
      reason: params.reason,
      actorId: params.actorId,
    });
    reversals.push(res.transaction);
  }

  return reversals;
}
