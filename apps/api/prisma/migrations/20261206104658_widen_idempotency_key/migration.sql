-- AlterTable
ALTER TABLE "leave_applications" ALTER COLUMN "idempotency_key" SET DATA TYPE VARCHAR(200);

-- AlterTable
ALTER TABLE "leave_balance_transactions" ALTER COLUMN "idempotency_key" SET DATA TYPE VARCHAR(200);
