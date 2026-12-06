-- CreateEnum
CREATE TYPE "ApprovalMode" AS ENUM ('SEQUENTIAL', 'PARALLEL');

-- CreateEnum
CREATE TYPE "ApproverType" AS ENUM ('REPORTING_MANAGER', 'SECONDARY_MANAGER', 'DEPARTMENT_HEAD', 'HR_ADMIN', 'SPECIFIC_USER', 'ROLE');

-- CreateEnum
CREATE TYPE "ApprovalAssignmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'DELEGATED', 'ESCALATED', 'REASSIGNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalActionType" AS ENUM ('APPROVE', 'REJECT', 'REQUEST_INFO', 'DELEGATE', 'ESCALATE', 'REASSIGN');

-- CreateEnum
CREATE TYPE "CommentVisibility" AS ENUM ('ALL', 'APPROVERS_HR');

-- CreateTable
CREATE TABLE "leave_application_comments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "visibility" "CommentVisibility" NOT NULL DEFAULT 'ALL',
    "body" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_application_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_workflows" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "description" VARCHAR(400),
    "routing_rules_json" JSONB NOT NULL DEFAULT '{}',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "approval_workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_workflow_steps" (
    "id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "mode" "ApprovalMode" NOT NULL DEFAULT 'SEQUENTIAL',
    "approver_type" "ApproverType" NOT NULL,
    "approver_ref_id" UUID,
    "condition_json" JSONB,
    "sla_hours" INTEGER,
    "escalation_target_type" "ApproverType",
    "escalation_target_id" UUID,
    "allow_auto_approve_on_timeout" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "approval_workflow_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_assignments" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "assigned_approver_id" UUID NOT NULL,
    "delegated_from_id" UUID,
    "status" "ApprovalAssignmentStatus" NOT NULL DEFAULT 'PENDING',
    "due_at" TIMESTAMPTZ(6),
    "acted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "approval_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_actions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" "ApprovalActionType" NOT NULL,
    "comment" VARCHAR(1000),
    "idempotency_key" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_delegations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "delegator_id" UUID NOT NULL,
    "delegate_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "scope_json" JSONB,
    "reason" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "approval_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_escalations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "leave_application_id" UUID NOT NULL,
    "escalated_from_id" UUID NOT NULL,
    "escalated_to_id" UUID,
    "reason" VARCHAR(500) NOT NULL,
    "auto_approved" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_escalations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_application_comments_organization_id_leave_applicatio_idx" ON "leave_application_comments"("organization_id", "leave_application_id", "created_at");

-- CreateIndex
CREATE INDEX "approval_workflows_organization_id_is_active_idx" ON "approval_workflows"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "approval_workflows_organization_id_code_key" ON "approval_workflows"("organization_id", "code");

-- CreateIndex
CREATE INDEX "approval_workflow_steps_workflow_id_step_order_idx" ON "approval_workflow_steps"("workflow_id", "step_order");

-- CreateIndex
CREATE INDEX "approval_assignments_organization_id_assigned_approver_id_s_idx" ON "approval_assignments"("organization_id", "assigned_approver_id", "status");

-- CreateIndex
CREATE INDEX "approval_assignments_organization_id_leave_application_id_s_idx" ON "approval_assignments"("organization_id", "leave_application_id", "step_order");

-- CreateIndex
CREATE INDEX "approval_assignments_status_due_at_idx" ON "approval_assignments"("status", "due_at");

-- CreateIndex
CREATE INDEX "approval_actions_organization_id_leave_application_id_creat_idx" ON "approval_actions"("organization_id", "leave_application_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "approval_actions_organization_id_idempotency_key_key" ON "approval_actions"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "approval_delegations_organization_id_delegator_id_is_active_idx" ON "approval_delegations"("organization_id", "delegator_id", "is_active", "start_date", "end_date");

-- CreateIndex
CREATE INDEX "approval_delegations_organization_id_delegate_id_is_active_idx" ON "approval_delegations"("organization_id", "delegate_id", "is_active");

-- CreateIndex
CREATE INDEX "approval_escalations_organization_id_leave_application_id_idx" ON "approval_escalations"("organization_id", "leave_application_id");

-- AddForeignKey
ALTER TABLE "leave_policy_leave_types" ADD CONSTRAINT "leave_policy_leave_types_approval_workflow_id_fkey" FOREIGN KEY ("approval_workflow_id") REFERENCES "approval_workflows"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_comments" ADD CONSTRAINT "leave_application_comments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_comments" ADD CONSTRAINT "leave_application_comments_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_application_comments" ADD CONSTRAINT "leave_application_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_workflows" ADD CONSTRAINT "approval_workflows_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_workflow_steps" ADD CONSTRAINT "approval_workflow_steps_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "approval_workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_assignments" ADD CONSTRAINT "approval_assignments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_assignments" ADD CONSTRAINT "approval_assignments_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_assignments" ADD CONSTRAINT "approval_assignments_assigned_approver_id_fkey" FOREIGN KEY ("assigned_approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_assignments" ADD CONSTRAINT "approval_assignments_delegated_from_id_fkey" FOREIGN KEY ("delegated_from_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "approval_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_actions" ADD CONSTRAINT "approval_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_delegator_id_fkey" FOREIGN KEY ("delegator_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_delegate_id_fkey" FOREIGN KEY ("delegate_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_delegations" ADD CONSTRAINT "approval_delegations_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_escalations" ADD CONSTRAINT "approval_escalations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_escalations" ADD CONSTRAINT "approval_escalations_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "approval_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_escalations" ADD CONSTRAINT "approval_escalations_leave_application_id_fkey" FOREIGN KEY ("leave_application_id") REFERENCES "leave_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_escalations" ADD CONSTRAINT "approval_escalations_escalated_from_id_fkey" FOREIGN KEY ("escalated_from_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_escalations" ADD CONSTRAINT "approval_escalations_escalated_to_id_fkey" FOREIGN KEY ("escalated_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
