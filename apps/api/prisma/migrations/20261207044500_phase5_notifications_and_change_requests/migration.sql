-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'IN_APP');

-- CreateEnum
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('QUEUED', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "LeaveChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "organization_settings" ADD COLUMN "smtp_config_json" JSONB;

-- CreateTable
CREATE TABLE "leave_cancellation_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" "LeaveChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "review_comment" VARCHAR(500),
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_cancellation_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_modification_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "original_snapshot_json" JSONB NOT NULL,
    "proposed_changes_json" JSONB NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" "LeaveChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by" UUID,
    "review_comment" VARCHAR(500),
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_modification_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_templates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "event_key" VARCHAR(80) NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "subject_template" VARCHAR(255) NOT NULL,
    "body_template" TEXT NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_key" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "entity_type" VARCHAR(80),
    "entity_id" VARCHAR(80),
    "metadata_json" JSONB,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "recipient_email" VARCHAR(255) NOT NULL,
    "event_key" VARCHAR(80) NOT NULL,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "body_html" TEXT,
    "body_text" TEXT,
    "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "provider_message_id" VARCHAR(255),
    "last_error" VARCHAR(1000),
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_key" VARCHAR(80) NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_cancellation_requests_organization_id_leave_applicati_idx" ON "leave_cancellation_requests"("organization_id", "leave_application_id", "status");

-- CreateIndex
CREATE INDEX "leave_modification_requests_organization_id_leave_applicati_idx" ON "leave_modification_requests"("organization_id", "leave_application_id", "status");

-- CreateIndex
CREATE INDEX "notification_templates_organization_id_event_key_is_active_idx" ON "notification_templates"("organization_id", "event_key", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_organization_id_event_key_channel_key" ON "notification_templates"("organization_id", "event_key", "channel");

-- CreateIndex
CREATE INDEX "notifications_organization_id_user_id_is_read_created_at_idx" ON "notifications"("organization_id", "user_id", "is_read", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_organization_id_user_id_created_at_idx" ON "notifications"("organization_id", "user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "email_logs_organization_id_status_created_at_idx" ON "email_logs"("organization_id", "status", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "email_logs_organization_id_dedupe_key_key" ON "email_logs"("organization_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "notification_preferences_organization_id_user_id_idx" ON "notification_preferences"("organization_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_organization_id_user_id_event_key_key" ON "notification_preferences"("organization_id", "user_id", "event_key");

-- AddForeignKey
ALTER TABLE "leave_cancellation_requests" ADD CONSTRAINT "leave_cancellation_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_cancellation_requests" ADD CONSTRAINT "leave_cancellation_requests_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_cancellation_requests" ADD CONSTRAINT "leave_cancellation_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_cancellation_requests" ADD CONSTRAINT "leave_cancellation_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_modification_requests" ADD CONSTRAINT "leave_modification_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_modification_requests" ADD CONSTRAINT "leave_modification_requests_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_modification_requests" ADD CONSTRAINT "leave_modification_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_modification_requests" ADD CONSTRAINT "leave_modification_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
