import { HalfDaySession, LeaveApplicationStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '@elms/shared';

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const timeHmSchema = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Expected HH:mm');

export const calculatePreviewSchema = z.object({
  employeeId: z.string().uuid().optional(),
  excludeLeaveId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid(),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  startHalf: z.nativeEnum(HalfDaySession).default(HalfDaySession.FULL),
  endHalf: z.nativeEnum(HalfDaySession).default(HalfDaySession.FULL),
  startTime: timeHmSchema.optional().nullable(),
  endTime: timeHmSchema.optional().nullable(),
});

export const createLeaveSchema = z.object({
  leaveTypeId: z.string().uuid(),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  startHalf: z.nativeEnum(HalfDaySession).default(HalfDaySession.FULL),
  endHalf: z.nativeEnum(HalfDaySession).default(HalfDaySession.FULL),
  startTime: timeHmSchema.optional().nullable(),
  endTime: timeHmSchema.optional().nullable(),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(1000),
  handoverPersonId: z.string().uuid().optional().nullable(),
  handoverNotes: z.string().trim().max(1000).optional().nullable(),
  contactDetails: z.string().trim().max(255).optional().nullable(),
  submitImmediately: z.boolean().default(true),
});

export const updateDraftLeaveSchema = createLeaveSchema.omit({ submitImmediately: true }).partial();

export const listLeavesQuerySchema = paginationQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
  leaveTypeId: z.string().uuid().optional(),
  status: z.nativeEnum(LeaveApplicationStatus).optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
});

export const leaveAttachmentParamsSchema = z.object({
  id: z.string().uuid(),
  attachmentId: z.string().uuid(),
});

export const createLeaveCommentSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
});

export const withdrawLeaveSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const cancelLeaveSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason (min 3 characters) is required').max(1000),
  mode: z.enum(['AUTO', 'REQUEST_APPROVAL']).default('AUTO'),
});

export const modifyLeaveSchema = z.object({
  leaveTypeId: z.string().uuid().optional(),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  startHalf: z.nativeEnum(HalfDaySession).default(HalfDaySession.FULL),
  endHalf: z.nativeEnum(HalfDaySession).default(HalfDaySession.FULL),
  startTime: timeHmSchema.optional().nullable(),
  endTime: timeHmSchema.optional().nullable(),
  reason: z.string().trim().min(3, 'Modification reason (min 3 characters) is required').max(1000),
  handoverNotes: z.string().trim().max(1000).optional().nullable(),
  contactDetails: z.string().trim().max(255).optional().nullable(),
});

export const modificationReviewSchema = z.object({
  comment: z.string().trim().max(500).optional(),
});

export const modificationRejectSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason (min 3 characters) is required').max(500),
});

export const requestIdParamSchema = z.object({
  requestId: z.string().uuid(),
});
