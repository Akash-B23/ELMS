import type { ApprovalMode, ApproverType } from '@prisma/client';

export interface StepCondition {
  leaveTypeIds?: string[];
  departmentIds?: string[];
  locationIds?: string[];
  minDurationDays?: number | null;
  maxDurationDays?: number | null;
}

export interface WorkflowStepSnapshot {
  stepOrder: number;
  mode: ApprovalMode;
  approverType: ApproverType;
  approverRefId?: string | null;
  conditionJson?: StepCondition | null;
  slaHours?: number | null;
  escalationTargetType?: ApproverType | null;
  escalationTargetId?: string | null;
  allowAutoApproveOnTimeout: boolean;
}

export interface WorkflowRoutingRules {
  leaveTypeIds?: string[];
  departmentIds?: string[];
  locationIds?: string[];
  minDays?: number | null;
  maxDays?: number | null;
  priority?: number;
}

export interface WorkflowSnapshot {
  workflowId: string | null;
  workflowCode: string;
  workflowName: string;
  routingRulesJson?: WorkflowRoutingRules | null;
  steps: WorkflowStepSnapshot[];
  snapshottedAt: string;
}

export interface LeaveRoutingAttributes {
  leaveTypeId: string;
  departmentId: string;
  locationId: string;
  requestedUnits: number;
  policyWorkflowId?: string | null;
}
