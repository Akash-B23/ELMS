import { ApprovalAssignmentStatus, DataScope, LeaveApplicationStatus } from '@prisma/client';
import { PERMISSIONS } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import type { AuthContext } from '../../types/express.js';
import { dateToIsoUtc, getTodayIsoInTimezone } from '../../engines/leave-calculation/index.js';
import { getBalancesForEmployee } from '../balances/balances.service.js';
import { getEmployeeVisibleHolidays } from '../calendars/calendars.service.js';

const PENDING_STATUSES: LeaveApplicationStatus[] = [
  LeaveApplicationStatus.SUBMITTED,
  LeaveApplicationStatus.PENDING_APPROVAL,
  LeaveApplicationStatus.PENDING_MANAGER_APPROVAL,
  LeaveApplicationStatus.PENDING_HR_REVIEW,
  LeaveApplicationStatus.PENDING_ADDITIONAL_APPROVAL,
  LeaveApplicationStatus.PARTIALLY_APPROVED,
  LeaveApplicationStatus.CANCELLATION_REQUESTED,
  LeaveApplicationStatus.CANCELLATION_PENDING_APPROVAL,
];

export async function getEmployeeDashboard(auth: AuthContext) {
  const canApprove = Boolean(auth.permissions[PERMISSIONS.LEAVE_APPROVE]);

  const [unreadCount, pendingApprovalsCount] = await Promise.all([
    prisma.notification.count({
      where: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        isRead: false,
      },
    }),
    canApprove
      ? prisma.approvalAssignment.count({
          where: {
            organizationId: auth.organizationId,
            assignedApproverId: auth.userId,
            status: ApprovalAssignmentStatus.PENDING,
          },
        })
      : Promise.resolve(0),
  ]);

  if (!auth.employeeProfileId) {
    const holidaysResult = await getEmployeeVisibleHolidays(auth);
    const todayIso = new Date().toISOString().slice(0, 10);
    const upcomingHolidays = holidaysResult.holidays
      .map((h) => ({
        id: h.id,
        name: h.name,
        date: dateToIsoUtc(h.date),
        holidayType: h.holidayType,
        isHalfDay: h.isHalfDay,
      }))
      .filter((h) => h.date >= todayIso)
      .slice(0, 5);

    return {
      leaveYear: new Date().getUTCFullYear(),
      policyName: null,
      summary: {
        totalAvailable: 0,
        totalConsumed: 0,
        totalPendingReserved: 0,
        pendingRequestCount: 0,
        approvedUpcomingCount: 0,
        unreadNotificationCount: unreadCount,
        pendingApprovalsCount,
      },
      balances: [],
      recentRequests: [],
      upcomingLeaves: [],
      upcomingHolidays,
    };
  }

  const profile = await prisma.employeeProfile.findFirst({
    where: { id: auth.employeeProfileId, organizationId: auth.organizationId, deletedAt: null },
    select: { timezone: true },
  });
  const todayIso = getTodayIsoInTimezone(profile?.timezone || 'UTC');
  const todayDate = new Date(`${todayIso}T00:00:00.000Z`);

  const [balancesData, holidaysData, recentRequests, upcomingLeaves, pendingRequestCount, approvedUpcomingCount] =
    await Promise.all([
      getBalancesForEmployee(auth, DataScope.SELF, auth.employeeProfileId),
      getEmployeeVisibleHolidays(auth, Number(todayIso.slice(0, 4))),
      prisma.leaveApplication.findMany({
        where: {
          organizationId: auth.organizationId,
          employeeId: auth.employeeProfileId,
        },
        include: {
          leaveType: { select: { id: true, code: true, name: true, displayColor: true, isPaid: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.leaveApplication.findMany({
        where: {
          organizationId: auth.organizationId,
          employeeId: auth.employeeProfileId,
          status: { in: [LeaveApplicationStatus.APPROVED, ...PENDING_STATUSES] },
          endDate: { gte: todayDate },
        },
        include: {
          leaveType: { select: { id: true, code: true, name: true, displayColor: true } },
        },
        orderBy: { startDate: 'asc' },
        take: 5,
      }),
      prisma.leaveApplication.count({
        where: {
          organizationId: auth.organizationId,
          employeeId: auth.employeeProfileId,
          status: { in: PENDING_STATUSES },
        },
      }),
      prisma.leaveApplication.count({
        where: {
          organizationId: auth.organizationId,
          employeeId: auth.employeeProfileId,
          status: LeaveApplicationStatus.APPROVED,
          endDate: { gte: todayDate },
        },
      }),
    ]);

  const paidBalances = balancesData.balances.filter((b) => b.leaveType.isPaid);
  const totalAvailable = Number(
    paidBalances.reduce((sum, b) => sum + b.availableBalance, 0).toFixed(2),
  );
  const totalConsumed = Number(
    paidBalances.reduce((sum, b) => sum + b.consumed, 0).toFixed(2),
  );
  const totalPendingReserved = Number(
    paidBalances.reduce((sum, b) => sum + b.pendingReserved, 0).toFixed(2),
  );

  const upcomingHolidays = holidaysData.holidays
    .map((h) => ({
      id: h.id,
      name: h.name,
      date: dateToIsoUtc(h.date),
      holidayType: h.holidayType,
      isHalfDay: h.isHalfDay,
    }))
    .filter((h) => h.date >= todayIso)
    .slice(0, 5);

  return {
    leaveYear: balancesData.leaveYear,
    policyName: balancesData.policyName,
    summary: {
      totalAvailable,
      totalConsumed,
      totalPendingReserved,
      pendingRequestCount,
      approvedUpcomingCount,
      unreadNotificationCount: unreadCount,
      pendingApprovalsCount,
    },
    balances: balancesData.balances,
    recentRequests: recentRequests.map((r) => ({
      id: r.id,
      referenceNumber: r.referenceNumber,
      startDate: dateToIsoUtc(r.startDate),
      endDate: dateToIsoUtc(r.endDate),
      deductibleUnits: Number(r.deductibleUnits),
      status: r.status,
      submittedAt: r.submittedAt,
      createdAt: r.createdAt,
      leaveType: r.leaveType,
    })),
    upcomingLeaves: upcomingLeaves.map((r) => ({
      id: r.id,
      referenceNumber: r.referenceNumber,
      startDate: dateToIsoUtc(r.startDate),
      endDate: dateToIsoUtc(r.endDate),
      deductibleUnits: Number(r.deductibleUnits),
      status: r.status,
      leaveType: r.leaveType,
    })),
    upcomingHolidays,
  };
}
