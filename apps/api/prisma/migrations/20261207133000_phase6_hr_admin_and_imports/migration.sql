-- CreateEnum
CREATE TYPE "LeaveAdjustmentType" AS ENUM ('CREDIT', 'DEBIT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "EncashmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPORTED');

-- CreateEnum
CREATE TYPE "ImportType" AS ENUM ('EMPLOYEES', 'OPENING_BALANCES', 'HOLIDAYS', 'EMPLOYEE_UPDATES');

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('PREVIEWED', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "employee_profiles"
  ADD COLUMN "employment_episode" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "scheduled_deactivation_at" TIMESTAMPTZ(6),
  ADD COLUMN "offboarding_target_status" "EmploymentStatus";

-- CreateTable
CREATE TABLE "leave_adjustments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_year" INTEGER NOT NULL,
    "adjustment_type" "LeaveAdjustmentType" NOT NULL,
    "amount" DECIMAL(8,3) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "ledger_tx_id" UUID NOT NULL,
    "reversed_transaction_id" UUID,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_encashment_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_year" INTEGER NOT NULL,
    "days_requested" DECIMAL(8,3) NOT NULL,
    "days_approved" DECIMAL(8,3),
    "status" "EncashmentStatus" NOT NULL DEFAULT 'PENDING',
    "reason" VARCHAR(500) NOT NULL,
    "reviewed_by" UUID,
    "review_comment" VARCHAR(500),
    "reviewed_at" TIMESTAMPTZ(6),
    "ledger_tx_id" UUID,
    "exported_at" TIMESTAMPTZ(6),
    "payroll_batch_ref" VARCHAR(100),
    "idempotency_key" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_encashment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "import_type" "ImportType" NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "status" "ImportJobStatus" NOT NULL DEFAULT 'PREVIEWED',
    "total_rows" INTEGER NOT NULL,
    "valid_rows" INTEGER NOT NULL,
    "failed_rows" INTEGER NOT NULL,
    "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
    "preview_data_json" JSONB,
    "summary_json" JSONB,
    "created_by" UUID NOT NULL,
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_errors" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "import_job_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "field" VARCHAR(100),
    "error_message" VARCHAR(500) NOT NULL,
    "raw_row_json" JSONB NOT NULL,

    CONSTRAINT "import_errors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_adjustments_ledger_tx_id_key" ON "leave_adjustments"("ledger_tx_id");

-- CreateIndex
CREATE INDEX "leave_adjustments_organization_id_employee_id_leave_year_idx" ON "leave_adjustments"("organization_id", "employee_id", "leave_year");

-- CreateIndex
CREATE INDEX "leave_adjustments_organization_id_created_at_idx" ON "leave_adjustments"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "leave_encashment_requests_ledger_tx_id_key" ON "leave_encashment_requests"("ledger_tx_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_encashment_requests_organization_id_idempotency_key_key" ON "leave_encashment_requests"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "leave_encashment_requests_organization_id_status_created_at_idx" ON "leave_encashment_requests"("organization_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "leave_encashment_requests_organization_id_employee_id_leave_idx" ON "leave_encashment_requests"("organization_id", "employee_id", "leave_year");

-- CreateIndex
CREATE INDEX "import_jobs_organization_id_created_at_idx" ON "import_jobs"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "import_errors_import_job_id_row_number_idx" ON "import_errors"("import_job_id", "row_number");

-- AddForeignKey
ALTER TABLE "leave_adjustments" ADD CONSTRAINT "leave_adjustments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_adjustments" ADD CONSTRAINT "leave_adjustments_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_adjustments" ADD CONSTRAINT "leave_adjustments_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_adjustments" ADD CONSTRAINT "leave_adjustments_ledger_tx_id_fkey" FOREIGN KEY ("ledger_tx_id") REFERENCES "leave_balance_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_adjustments" ADD CONSTRAINT "leave_adjustments_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_requests" ADD CONSTRAINT "leave_encashment_requests_ledger_tx_id_fkey" FOREIGN KEY ("ledger_tx_id") REFERENCES "leave_balance_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_confirmed_by_fkey" FOREIGN KEY ("confirmed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_import_job_id_fkey" FOREIGN KEY ("import_job_id") REFERENCES "import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
