-- CreateEnum
CREATE TYPE "LeaveCategory" AS ENUM ('LEAVE', 'WFH');

-- CreateEnum
CREATE TYPE "ScheduleType" AS ENUM ('MON_FRI', 'MON_SAT', 'CUSTOM', 'ROTATING');

-- CreateEnum
CREATE TYPE "HolidayType" AS ENUM ('PUBLIC', 'REGIONAL', 'COMPANY', 'OPTIONAL', 'RESTRICTED');

-- CreateEnum
CREATE TYPE "AccrualFrequency" AS ENUM ('FRONT_LOADED', 'MONTHLY', 'QUARTERLY', 'DAILY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ProrationMethod" AS ENUM ('NONE', 'DAILY_PRO_RATA', 'MONTHLY_CUTOFF');

-- CreateEnum
CREATE TYPE "RoundingMode" AS ENUM ('NONE', 'NEAREST_HALF', 'FLOOR_HALF', 'CEIL_HALF', 'NEAREST_QUARTER');

-- CreateEnum
CREATE TYPE "ConsumptionPriority" AS ENUM ('CARRY_FORWARD_FIRST', 'CURRENT_FIRST');

-- CreateEnum
CREATE TYPE "PolicyVersionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateTable
CREATE TABLE "working_calendars" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "schedule_type" "ScheduleType" NOT NULL DEFAULT 'MON_FRI',
    "hours_per_day" DECIMAL(4,2) NOT NULL DEFAULT 8.00,
    "cycle_length_days" INTEGER NOT NULL DEFAULT 7,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "working_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "working_calendar_days" (
    "id" UUID NOT NULL,
    "working_calendar_id" UUID NOT NULL,
    "day_index" INTEGER NOT NULL,
    "is_working" BOOLEAN NOT NULL DEFAULT true,
    "start_time" VARCHAR(5),
    "end_time" VARCHAR(5),
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "is_half_day" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "working_calendar_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_calendars" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "year" INTEGER NOT NULL,
    "location_id" UUID,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "holiday_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "holiday_calendar_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "date" DATE NOT NULL,
    "holiday_type" "HolidayType" NOT NULL DEFAULT 'PUBLIC',
    "is_half_day" BOOLEAN NOT NULL DEFAULT false,
    "description" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(400),
    "display_color" VARCHAR(20) NOT NULL DEFAULT '#4f46e5',
    "category" "LeaveCategory" NOT NULL DEFAULT 'LEAVE',
    "is_paid" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "allow_half_day" BOOLEAN NOT NULL DEFAULT true,
    "allow_hourly" BOOLEAN NOT NULL DEFAULT false,
    "allow_negative_balance" BOOLEAN NOT NULL DEFAULT false,
    "allow_backdated" BOOLEAN NOT NULL DEFAULT true,
    "attachment_required" BOOLEAN NOT NULL DEFAULT false,
    "attachment_threshold_days" INTEGER,
    "eligibility_json" JSONB,
    "effective_from" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" DATE,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "description" VARCHAR(400),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_policy_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "leave_year_type" VARCHAR(20) NOT NULL DEFAULT 'CALENDAR',
    "leave_year_start_month" INTEGER NOT NULL DEFAULT 1,
    "pending_strategy" VARCHAR(32) NOT NULL DEFAULT 'RESERVE_ON_SUBMIT',
    "eligibility_rules_json" JSONB,
    "status" "PolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_policy_leave_types" (
    "id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "leave_type_id" UUID NOT NULL,
    "annual_entitlement" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "min_duration" DECIMAL(5,2) NOT NULL DEFAULT 0.50,
    "max_duration" DECIMAL(5,2),
    "max_consecutive_days" INTEGER,
    "advance_notice_days" INTEGER NOT NULL DEFAULT 0,
    "booking_horizon_days" INTEGER,
    "probation_eligible" BOOLEAN NOT NULL DEFAULT true,
    "max_negative_balance" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "backdate_limit_days" INTEGER,
    "sandwich_rule_json" JSONB NOT NULL DEFAULT '{"mode":"DISABLED"}',
    "approval_workflow_id" UUID,

    CONSTRAINT "leave_policy_leave_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_entitlements" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "policy_leave_type_id" UUID NOT NULL,
    "employment_type_id" UUID,
    "tenure_min_months" INTEGER,
    "tenure_max_months" INTEGER,
    "entitlement_days" DECIMAL(6,2) NOT NULL,

    CONSTRAINT "leave_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_accrual_rules" (
    "id" UUID NOT NULL,
    "policy_leave_type_id" UUID NOT NULL,
    "frequency" "AccrualFrequency" NOT NULL DEFAULT 'MONTHLY',
    "accrual_day" INTEGER,
    "proration_method" "ProrationMethod" NOT NULL DEFAULT 'DAILY_PRO_RATA',
    "joining_cutoff_day" INTEGER,
    "rounding_mode" "RoundingMode" NOT NULL DEFAULT 'NEAREST_HALF',
    "custom_schedule_json" JSONB,

    CONSTRAINT "leave_accrual_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_carry_forward_rules" (
    "id" UUID NOT NULL,
    "policy_leave_type_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "max_carry_forward_days" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "expiry_months" INTEGER,
    "expiry_date_rule" VARCHAR(40),
    "consumption_priority" "ConsumptionPriority" NOT NULL DEFAULT 'CARRY_FORWARD_FIRST',

    CONSTRAINT "leave_carry_forward_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_encashment_rules" (
    "id" UUID NOT NULL,
    "policy_leave_type_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "min_balance_to_retain" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "max_encashment_days" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "requires_hr_approval" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "leave_encashment_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_leave_policies" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "assigned_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_leave_policies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "working_calendars_organization_id_is_active_idx" ON "working_calendars"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "working_calendars_organization_id_code_key" ON "working_calendars"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "working_calendar_days_working_calendar_id_day_index_key" ON "working_calendar_days"("working_calendar_id", "day_index");

-- CreateIndex
CREATE INDEX "holiday_calendars_organization_id_year_is_active_idx" ON "holiday_calendars"("organization_id", "year", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "holiday_calendars_organization_id_code_year_key" ON "holiday_calendars"("organization_id", "code", "year");

-- CreateIndex
CREATE INDEX "holidays_organization_id_date_idx" ON "holidays"("organization_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_holiday_calendar_id_date_name_key" ON "holidays"("holiday_calendar_id", "date", "name");

-- CreateIndex
CREATE INDEX "leave_types_organization_id_is_active_idx" ON "leave_types"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "leave_types_organization_id_code_key" ON "leave_types"("organization_id", "code");

-- CreateIndex
CREATE INDEX "leave_policies_organization_id_is_active_idx" ON "leave_policies"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "leave_policies_organization_id_code_key" ON "leave_policies"("organization_id", "code");

-- CreateIndex
CREATE INDEX "leave_policy_versions_organization_id_policy_id_status_effe_idx" ON "leave_policy_versions"("organization_id", "policy_id", "status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "leave_policy_versions_policy_id_version_number_key" ON "leave_policy_versions"("policy_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "leave_policy_leave_types_policy_version_id_leave_type_id_key" ON "leave_policy_leave_types"("policy_version_id", "leave_type_id");

-- CreateIndex
CREATE INDEX "leave_entitlements_organization_id_policy_leave_type_id_idx" ON "leave_entitlements"("organization_id", "policy_leave_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_accrual_rules_policy_leave_type_id_key" ON "leave_accrual_rules"("policy_leave_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_carry_forward_rules_policy_leave_type_id_key" ON "leave_carry_forward_rules"("policy_leave_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_encashment_rules_policy_leave_type_id_key" ON "leave_encashment_rules"("policy_leave_type_id");

-- CreateIndex
CREATE INDEX "employee_leave_policies_organization_id_employee_id_effecti_idx" ON "employee_leave_policies"("organization_id", "employee_id", "effective_from" DESC);

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_work_schedule_id_fkey" FOREIGN KEY ("work_schedule_id") REFERENCES "working_calendars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_holiday_calendar_id_fkey" FOREIGN KEY ("holiday_calendar_id") REFERENCES "holiday_calendars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_leave_policy_id_fkey" FOREIGN KEY ("leave_policy_id") REFERENCES "leave_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_calendars" ADD CONSTRAINT "working_calendars_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_calendar_days" ADD CONSTRAINT "working_calendar_days_working_calendar_id_fkey" FOREIGN KEY ("working_calendar_id") REFERENCES "working_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_calendars" ADD CONSTRAINT "holiday_calendars_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holiday_calendars" ADD CONSTRAINT "holiday_calendars_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_holiday_calendar_id_fkey" FOREIGN KEY ("holiday_calendar_id") REFERENCES "holiday_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_types" ADD CONSTRAINT "leave_types_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policies" ADD CONSTRAINT "leave_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policy_versions" ADD CONSTRAINT "leave_policy_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policy_versions" ADD CONSTRAINT "leave_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "leave_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policy_leave_types" ADD CONSTRAINT "leave_policy_leave_types_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "leave_policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_policy_leave_types" ADD CONSTRAINT "leave_policy_leave_types_leave_type_id_fkey" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_policy_leave_type_id_fkey" FOREIGN KEY ("policy_leave_type_id") REFERENCES "leave_policy_leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_employment_type_id_fkey" FOREIGN KEY ("employment_type_id") REFERENCES "employment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_accrual_rules" ADD CONSTRAINT "leave_accrual_rules_policy_leave_type_id_fkey" FOREIGN KEY ("policy_leave_type_id") REFERENCES "leave_policy_leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_carry_forward_rules" ADD CONSTRAINT "leave_carry_forward_rules_policy_leave_type_id_fkey" FOREIGN KEY ("policy_leave_type_id") REFERENCES "leave_policy_leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_encashment_rules" ADD CONSTRAINT "leave_encashment_rules_policy_leave_type_id_fkey" FOREIGN KEY ("policy_leave_type_id") REFERENCES "leave_policy_leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leave_policies" ADD CONSTRAINT "employee_leave_policies_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leave_policies" ADD CONSTRAINT "employee_leave_policies_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employee_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leave_policies" ADD CONSTRAINT "employee_leave_policies_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "leave_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leave_policies" ADD CONSTRAINT "employee_leave_policies_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
