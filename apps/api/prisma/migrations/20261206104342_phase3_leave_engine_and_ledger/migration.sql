-- CreateEnum
CREATE TYPE "LeaveApplicationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'PENDING_HR_REVIEW', 'PENDING_MANAGER_APPROVAL', 'PENDING_ADDITIONAL_APPROVAL', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED', 'CANCELLATION_REQUESTED', 'CANCELLATION_PENDING_APPROVAL', 'REVOKED', 'EXPIRED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "HalfDaySession" AS ENUM ('FULL', 'FIRST_HALF', 'SECOND_HALF', 'HOURLY');

-- CreateEnum
CREATE TYPE "DayClassification" AS ENUM ('WORKING', 'WEEKEND', 'HOLIDAY', 'SANDWICH');

-- CreateEnum
CREATE TYPE "LedgerTxType" AS ENUM ('OPENING', 'ACCRUAL', 'CARRY_FORWARD', 'ADJUSTMENT', 'RESERVE', 'RELEASE', 'CONSUME', 'EXPIRY', 'ENCASHMENT', 'REVERSAL');

-- CreateTable
CREATE TABLE "leave_balance_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_year" INTEGER NOT NULL,
    "opening_balance" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "accrued" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "carry_forward" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "adjusted" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "pending_reserved" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "consumed" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "expired" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "encashed" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "available_balance" DECIMAL(8,3) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_balance_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_balance_transactions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "balance_account_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "leave_application_id" UUID,
    "tx_type" "LedgerTxType" NOT NULL,
    "amount" DECIMAL(8,3) NOT NULL,
    "balance_after" DECIMAL(8,3) NOT NULL,
    "period_key" VARCHAR(40),
    "idempotency_key" VARCHAR(120) NOT NULL,
    "reversed_transaction_id" UUID,
    "reason" VARCHAR(500) NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_balance_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_applications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "reference_number" VARCHAR(40) NOT NULL,
    "employee_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "policy_snapshot_json" JSONB NOT NULL,
    "workflow_snapshot_json" JSONB NOT NULL,
    "leave_year" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "start_half" "HalfDaySession" NOT NULL DEFAULT 'FULL',
    "end_half" "HalfDaySession" NOT NULL DEFAULT 'FULL',
    "start_time" VARCHAR(5),
    "end_time" VARCHAR(5),
    "timezone" VARCHAR(64) NOT NULL,
    "calendar_days" INTEGER NOT NULL,
    "working_days" DECIMAL(8,3) NOT NULL,
    "weekend_days" INTEGER NOT NULL,
    "holiday_days" INTEGER NOT NULL,
    "sandwich_days" INTEGER NOT NULL,
    "requested_units" DECIMAL(8,3) NOT NULL,
    "deductible_units" DECIMAL(8,3) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "handover_person_id" UUID,
    "handover_notes" VARCHAR(1000),
    "contact_details" VARCHAR(255),
    "status" "LeaveApplicationStatus" NOT NULL DEFAULT 'DRAFT',
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" VARCHAR(120),
    "submitted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_application_days" (
    "id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "day_type" "DayClassification" NOT NULL,
    "unit_value" DECIMAL(6,3) NOT NULL,
    "is_half_day" BOOLEAN NOT NULL DEFAULT false,
    "hours" DECIMAL(5,2),

    CONSTRAINT "leave_application_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_attachments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(120) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_application_history" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "from_status" "LeaveApplicationStatus",
    "to_status" "LeaveApplicationStatus" NOT NULL,
    "actor_id" UUID,
    "approval_step" INTEGER,
    "comment" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_application_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "job_type" VARCHAR(64) NOT NULL,
    "period_key" VARCHAR(40) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "summary_json" JSONB,

    CONSTRAINT "scheduled_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_balance_accounts_organization_id_employee_id_leave_ye_idx" ON "leave_balance_accounts"("organization_id", "employee_id", "leave_year");

-- CreateIndex
CREATE UNIQUE INDEX "leave_balance_accounts_organization_id_employee_id_leave_ty_key" ON "leave_balance_accounts"("organization_id", "employee_id", "leave_type_id", "leave_year");

-- CreateIndex
CREATE INDEX "leave_balance_transactions_organization_id_balance_account__idx" ON "leave_balance_transactions"("organization_id", "balance_account_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "leave_balance_transactions_organization_id_employee_id_crea_idx" ON "leave_balance_transactions"("organization_id", "employee_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "leave_balance_transactions_organization_id_idempotency_key_key" ON "leave_balance_transactions"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "leave_balance_transactions_organization_id_employee_id_leav_key" ON "leave_balance_transactions"("organization_id", "employee_id", "leave_type_id", "tx_type", "period_key");

-- CreateIndex
CREATE INDEX "leave_applications_organization_id_status_idx" ON "leave_applications"("organization_id", "status");

-- CreateIndex
CREATE INDEX "leave_applications_organization_id_employee_id_start_date_e_idx" ON "leave_applications"("organization_id", "employee_id", "start_date", "end_date");

-- CreateIndex
CREATE INDEX "leave_applications_organization_id_created_at_idx" ON "leave_applications"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "leave_applications_organization_id_reference_number_key" ON "leave_applications"("organization_id", "reference_number");

-- CreateIndex
CREATE UNIQUE INDEX "leave_applications_organization_id_idempotency_key_key" ON "leave_applications"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "leave_application_days_leave_application_id_idx" ON "leave_application_days"("leave_application_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_application_days_leave_application_id_date_key" ON "leave_application_days"("leave_application_id", "date");

-- CreateIndex
CREATE INDEX "leave_attachments_organization_id_leave_application_id_idx" ON "leave_attachments"("organization_id", "leave_application_id");

-- CreateIndex
CREATE INDEX "leave_application_history_organization_id_leave_application_idx" ON "leave_application_history"("organization_id", "leave_application_id", "created_at");

-- CreateIndex
CREATE INDEX "scheduled_jobs_organization_id_job_type_period_key_idx" ON "scheduled_jobs"("organization_id", "job_type", "period_key");

-- AddForeignKey
ALTER TABLE "leave_balance_accounts" ADD CONSTRAINT "leave_balance_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_accounts" ADD CONSTRAINT "leave_balance_accounts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_accounts" ADD CONSTRAINT "leave_balance_accounts_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_balance_account_id_fkey" FOREIGN KEY ("balance_account_id") REFERENCES "leave_balance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_reversed_transaction_id_fkey" FOREIGN KEY ("reversed_transaction_id") REFERENCES "leave_balance_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "leave_balance_transactions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_applications" ADD CONSTRAINT "leave_applications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_applications" ADD CONSTRAINT "leave_applications_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_applications" ADD CONSTRAINT "leave_applications_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_applications" ADD CONSTRAINT "leave_applications_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "leave_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_applications" ADD CONSTRAINT "leave_applications_handover_person_id_fkey" FOREIGN KEY ("handover_person_id") REFERENCES "employee_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_days" ADD CONSTRAINT "leave_application_days_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_attachments" ADD CONSTRAINT "leave_attachments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_attachments" ADD CONSTRAINT "leave_attachments_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_attachments" ADD CONSTRAINT "leave_attachments_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_history" ADD CONSTRAINT "leave_application_history_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_history" ADD CONSTRAINT "leave_application_history_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_history" ADD CONSTRAINT "leave_application_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_jobs" ADD CONSTRAINT "scheduled_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
