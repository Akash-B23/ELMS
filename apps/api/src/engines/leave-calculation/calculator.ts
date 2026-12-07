import { TERMINAL_OR_INACTIVE_LEAVE_STATUSES } from '@elms/shared';
import { computeLeaveYearBounds } from './proration.js';
import {
  addDaysIso,
  diffDaysIso,
  enumerateDatesIso,
  getTodayIsoInTimezone,
  isoDateToUtcDate,
  round3,
  timeHmToMinutes,
  zonedDateTimeToUtcMs,
} from './timezone.js';
import type { CalculatedDayBreakdown, LeaveCalculationInput, LeaveCalculationResult } from './types.js';

const ROTATING_ANCHOR_ISO = '1970-01-05'; // Monday

function hasTimeOverlap(
  aStart: string | null | undefined,
  aEnd: string | null | undefined,
  bStart: string | null | undefined,
  bEnd: string | null | undefined,
): boolean {
  if (!aStart || !aEnd || !bStart || !bEnd) return true;
  const s1 = timeHmToMinutes(aStart);
  const e1 = timeHmToMinutes(aEnd);
  const s2 = timeHmToMinutes(bStart);
  const e2 = timeHmToMinutes(bEnd);
  return s1 < e2 && s2 < e1;
}

export function calculateLeaveBreakdown(input: LeaveCalculationInput): LeaveCalculationResult {
  const errors: Array<{ code: string; message: string }> = [];
  const warnings: string[] = [];

  const tz = input.employee.timezone || 'UTC';
  const todayIso = input.todayIso ?? getTodayIsoInTimezone(tz);

  if (input.startDate > input.endDate) {
    errors.push({ code: 'INVALID_DATE_RANGE', message: 'End date must be on or after start date.' });
  }

  // Employee eligibility gates
  const isNoticeWithLwd =
    input.employee.employmentStatus === 'NOTICE' && Boolean(input.employee.lastWorkingDate);
  if (
    input.employee.employmentStatus !== 'ACTIVE' &&
    input.employee.employmentStatus !== 'PROBATION' &&
    !isNoticeWithLwd
  ) {
    errors.push({
      code: 'INELIGIBLE_EMPLOYMENT_STATUS',
      message: `Employees with status '${input.employee.employmentStatus}' cannot apply for leave.`,
    });
  }

  const isProbation =
    input.employee.employmentStatus === 'PROBATION' ||
    (input.employee.probationEndDate !== null && input.startDate <= input.employee.probationEndDate);
  if (isProbation && !input.policyLeaveType.probationEligible) {
    errors.push({
      code: 'PROBATION_INELIGIBLE',
      message: `${input.leaveType.name} is not available during the probation period.`,
    });
  }

  if (input.employee.lastWorkingDate && input.endDate > input.employee.lastWorkingDate) {
    errors.push({
      code: 'PAST_LAST_WORKING_DATE',
      message: `Leave cannot extend past your last working date (${input.employee.lastWorkingDate}).`,
    });
  }

  // Leave type active & effective window
  if (!input.leaveType.isActive) {
    errors.push({
      code: 'LEAVE_TYPE_INACTIVE',
      message: `${input.leaveType.name} is currently inactive.`,
    });
  }
  if (
    input.startDate < input.leaveType.effectiveFrom ||
    (input.leaveType.effectiveTo && input.endDate > input.leaveType.effectiveTo)
  ) {
    errors.push({
      code: 'LEAVE_TYPE_OUTSIDE_EFFECTIVE_WINDOW',
      message: `${input.leaveType.name} is not effective for the selected dates.`,
    });
  }

  // Backdating, advance notice, booking horizon
  if (input.startDate < todayIso) {
    if (!input.leaveType.allowBackdated) {
      errors.push({
        code: 'BACKDATED_NOT_ALLOWED',
        message: `${input.leaveType.name} does not allow backdated leave applications.`,
      });
    } else if (input.policyLeaveType.backdateLimitDays !== null) {
      const daysPast = diffDaysIso(todayIso, input.startDate);
      if (daysPast > input.policyLeaveType.backdateLimitDays) {
        errors.push({
          code: 'BACKDATE_LIMIT_EXCEEDED',
          message: `Backdated requests for ${input.leaveType.name} are limited to ${input.policyLeaveType.backdateLimitDays} days.`,
        });
      }
    }
  } else if (input.policyLeaveType.advanceNoticeDays > 0) {
    const noticeGiven = diffDaysIso(input.startDate, todayIso);
    if (noticeGiven < input.policyLeaveType.advanceNoticeDays) {
      errors.push({
        code: 'ADVANCE_NOTICE_REQUIRED',
        message: `${input.leaveType.name} requires at least ${input.policyLeaveType.advanceNoticeDays} days advance notice.`,
      });
    }
  }

  if (input.policyLeaveType.bookingHorizonDays !== null && input.endDate > todayIso) {
    const horizon = diffDaysIso(input.endDate, todayIso);
    if (horizon > input.policyLeaveType.bookingHorizonDays) {
      errors.push({
        code: 'BOOKING_HORIZON_EXCEEDED',
        message: `Leave cannot be booked more than ${input.policyLeaveType.bookingHorizonDays} days in advance.`,
      });
    }
  }

  // Overlap detection
  const excludedSet = new Set<string>(TERMINAL_OR_INACTIVE_LEAVE_STATUSES);
  for (const existing of input.existingLeaves) {
    if (excludedSet.has(existing.status)) continue;
    if (existing.startDate <= input.endDate && existing.endDate >= input.startDate) {
      const bothSingleSameDay =
        input.startDate === input.endDate &&
        existing.startDate === existing.endDate &&
        input.startDate === existing.startDate;

      if (bothSingleSameDay) {
        const disjointHalfDays =
          (input.startHalf === 'FIRST_HALF' && existing.startHalf === 'SECOND_HALF') ||
          (input.startHalf === 'SECOND_HALF' && existing.startHalf === 'FIRST_HALF');
        const disjointHourly =
          input.startHalf === 'HOURLY' &&
          existing.startHalf === 'HOURLY' &&
          !hasTimeOverlap(input.startTime, input.endTime, existing.startTime, existing.endTime);

        if (disjointHalfDays || disjointHourly) {
          continue;
        }
      }

      errors.push({
        code: 'OVERLAPPING_LEAVE',
        message: `Selected dates overlap with existing leave ${existing.referenceNumber} (${existing.startDate} to ${existing.endDate}).`,
      });
      break;
    }
  }

  const holidayMap = new Map(
    input.holidays
      .filter((h) => h.holidayType === 'PUBLIC' || h.holidayType === 'REGIONAL' || h.holidayType === 'COMPANY')
      .map((h) => [h.date, h]),
  );

  const dates = input.startDate <= input.endDate ? enumerateDatesIso(input.startDate, input.endDate) : [];
  const days: CalculatedDayBreakdown[] = [];
  const ruleByIndex = new Map(input.workingSchedule.days.map((d) => [d.dayIndex, d]));

  for (const dateIso of dates) {
    let dayIndex: number;
    if (input.workingSchedule.scheduleType === 'ROTATING') {
      const cycleLen = Math.max(1, input.workingSchedule.cycleLengthDays || 7);
      const offset = diffDaysIso(dateIso, ROTATING_ANCHOR_ISO);
      dayIndex = ((offset % cycleLen) + cycleLen) % cycleLen;
    } else {
      dayIndex = isoDateToUtcDate(dateIso).getUTCDay();
    }

    const dayRule = ruleByIndex.get(dayIndex);
    const holiday = holidayMap.get(dateIso);

    if (holiday && !holiday.isHalfDay) {
      days.push({
        date: dateIso,
        dayType: 'HOLIDAY',
        unitValue: 0,
        isHalfDay: false,
        hours: null,
        holidayName: holiday.name,
      });
    } else if (!dayRule || !dayRule.isWorking) {
      days.push({
        date: dateIso,
        dayType: 'WEEKEND',
        unitValue: 0,
        isHalfDay: false,
        hours: null,
        holidayName: holiday?.name ?? null,
      });
    } else if (holiday && holiday.isHalfDay) {
      days.push({
        date: dateIso,
        dayType: 'WORKING',
        unitValue: 0.5,
        isHalfDay: true,
        hours: null,
        holidayName: holiday.name,
      });
    } else {
      days.push({
        date: dateIso,
        dayType: 'WORKING',
        unitValue: dayRule.isHalfDay ? 0.5 : 1,
        isHalfDay: dayRule.isHalfDay,
        hours: null,
        holidayName: null,
      });
    }
  }

  // Half-day and Hourly processing
  const isSingleDay = dates.length === 1;
  if (dates.length > 0) {
    if (isSingleDay) {
      const d = days[0];
      if (d && input.startHalf === 'HOURLY') {
        if (!input.leaveType.allowHourly) {
          errors.push({
            code: 'HOURLY_NOT_ALLOWED',
            message: `${input.leaveType.name} does not support hourly leave.`,
          });
        } else if (!input.startTime || !input.endTime) {
          errors.push({
            code: 'HOURLY_TIMES_REQUIRED',
            message: 'Start time and end time are required for hourly leave.',
          });
        } else if (d.dayType !== 'WORKING') {
          errors.push({
            code: 'NON_WORKING_DAY',
            message: `Hourly leave can only be applied on a scheduled working day (${d.date} is ${d.dayType}).`,
          });
        } else {
          try {
            const startUtc = zonedDateTimeToUtcMs(d.date, input.startTime, tz);
            const endUtc = zonedDateTimeToUtcMs(d.date, input.endTime, tz);
            if (endUtc <= startUtc) {
              errors.push({
                code: 'INVALID_TIME_RANGE',
                message: 'End time must be after start time.',
              });
            } else {
              const dayIndex =
                input.workingSchedule.scheduleType === 'ROTATING'
                  ? ((diffDaysIso(d.date, ROTATING_ANCHOR_ISO) % Math.max(1, input.workingSchedule.cycleLengthDays)) +
                      Math.max(1, input.workingSchedule.cycleLengthDays)) %
                    Math.max(1, input.workingSchedule.cycleLengthDays)
                  : isoDateToUtcDate(d.date).getUTCDay();
              const dayRule = ruleByIndex.get(dayIndex);

              if (dayRule?.startTime && dayRule?.endTime) {
                const shiftStartUtc = zonedDateTimeToUtcMs(d.date, dayRule.startTime, tz);
                let shiftEndUtc = zonedDateTimeToUtcMs(d.date, dayRule.endTime, tz);
                if (shiftEndUtc <= shiftStartUtc) {
                  shiftEndUtc = zonedDateTimeToUtcMs(addDaysIso(d.date, 1), dayRule.endTime, tz);
                }
                if (startUtc < shiftStartUtc || endUtc > shiftEndUtc) {
                  errors.push({
                    code: 'OUTSIDE_SHIFT_WINDOW',
                    message: `Hourly request (${input.startTime}–${input.endTime}) must fall within scheduled shift (${dayRule.startTime}–${dayRule.endTime}).`,
                  });
                }
              }

              const elapsedHours = (endUtc - startUtc) / 3_600_000;
              const hoursPerDay = Math.max(1, input.workingSchedule.hoursPerDay);
              if (elapsedHours > hoursPerDay) {
                errors.push({
                  code: 'EXCEEDS_DAILY_HOURS',
                  message: `Hourly request (${elapsedHours.toFixed(2)}h) exceeds daily working hours (${hoursPerDay}h).`,
                });
              } else {
                d.unitValue = round3(elapsedHours / hoursPerDay);
                d.hours = Math.round(elapsedHours * 100) / 100;
                d.isHalfDay = false;
              }
            }
          } catch (err) {
            errors.push({
              code: 'INVALID_TIME_ZONE_OR_DST',
              message: err instanceof Error ? err.message : 'Invalid hourly time for timezone.',
            });
          }
        }
      } else if (d && (input.startHalf === 'FIRST_HALF' || input.startHalf === 'SECOND_HALF')) {
        if (!input.leaveType.allowHalfDay) {
          errors.push({
            code: 'HALF_DAY_NOT_ALLOWED',
            message: `${input.leaveType.name} does not support half-day requests.`,
          });
        } else if (d.dayType !== 'WORKING') {
          errors.push({
            code: 'NON_WORKING_DAY',
            message: `Half-day leave can only be applied on a scheduled working day (${d.date} is ${d.dayType}).`,
          });
        } else {
          d.unitValue = 0.5;
          d.isHalfDay = true;
        }
      }
    } else {
      // Multi-day
      if (input.startHalf === 'HOURLY' || input.endHalf === 'HOURLY') {
        errors.push({
          code: 'HOURLY_MULTI_DAY_NOT_SUPPORTED',
          message: 'Hourly leave is supported for single-day requests only.',
        });
      }
      if (input.startHalf === 'FIRST_HALF') {
        errors.push({
          code: 'INVALID_START_HALF',
          message: 'Multi-day leave may start with Full Day or Second Half only.',
        });
      }
      if (input.endHalf === 'SECOND_HALF') {
        errors.push({
          code: 'INVALID_END_HALF',
          message: 'Multi-day leave may end with Full Day or First Half only.',
        });
      }

      if (input.startHalf === 'SECOND_HALF') {
        const firstDay = days[0];
        if (firstDay) {
          if (!input.leaveType.allowHalfDay) {
            errors.push({
              code: 'HALF_DAY_NOT_ALLOWED',
              message: `${input.leaveType.name} does not support half-day requests.`,
            });
          } else if (firstDay.dayType !== 'WORKING') {
            errors.push({
              code: 'NON_WORKING_DAY',
              message: `Half-day start (${firstDay.date}) must be a working day.`,
            });
          } else {
            firstDay.unitValue = Math.min(firstDay.unitValue, 0.5);
            firstDay.isHalfDay = true;
          }
        }
      }

      if (input.endHalf === 'FIRST_HALF') {
        const lastDay = days[days.length - 1];
        if (lastDay) {
          if (!input.leaveType.allowHalfDay) {
            errors.push({
              code: 'HALF_DAY_NOT_ALLOWED',
              message: `${input.leaveType.name} does not support half-day requests.`,
            });
          } else if (lastDay.dayType !== 'WORKING') {
            errors.push({
              code: 'NON_WORKING_DAY',
              message: `Half-day end (${lastDay.date}) must be a working day.`,
            });
          } else {
            lastDay.unitValue = Math.min(lastDay.unitValue, 0.5);
            lastDay.isHalfDay = true;
          }
        }
      }
    }
  }

  // Sandwich rule evaluation
  const sandwichMode = input.policyLeaveType.sandwichRule?.mode ?? 'DISABLED';
  if (sandwichMode !== 'DISABLED' && days.length >= 3) {
    const firstWorkingIdx = days.findIndex((d) => d.dayType === 'WORKING' && d.unitValue > 0);
    let lastWorkingIdx = -1;
    for (let i = days.length - 1; i >= 0; i -= 1) {
      const dayItem = days[i];
      if (dayItem && dayItem.dayType === 'WORKING' && dayItem.unitValue > 0) {
        lastWorkingIdx = i;
        break;
      }
    }

    if (firstWorkingIdx !== -1 && lastWorkingIdx > firstWorkingIdx) {
      for (let i = firstWorkingIdx + 1; i < lastWorkingIdx; i += 1) {
        const day = days[i];
        if (!day) continue;
        if (sandwichMode === 'INTERVENING_WEEKENDS_ONLY' && day.dayType === 'WEEKEND') {
          day.dayType = 'SANDWICH';
          day.unitValue = 1;
        } else if (
          sandwichMode === 'INTERVENING_ALL_NON_WORKING' &&
          (day.dayType === 'WEEKEND' || day.dayType === 'HOLIDAY')
        ) {
          day.dayType = 'SANDWICH';
          day.unitValue = 1;
        }
      }
    }
  }

  const calendarDays = days.length;
  const workingDays = round3(days.filter((d) => d.dayType === 'WORKING').reduce((acc, d) => acc + d.unitValue, 0));
  const weekendDays = days.filter((d) => d.dayType === 'WEEKEND').length;
  const holidayDays = days.filter((d) => d.dayType === 'HOLIDAY').length;
  const sandwichDays = days.filter((d) => d.dayType === 'SANDWICH').length;
  const requestedUnits = round3(days.reduce((acc, d) => acc + d.unitValue, 0));

  if (sandwichDays > 0) {
    warnings.push(
      `${sandwichDays} intervening non-working day(s) counted as SANDWICH under policy rule (${sandwichMode}).`,
    );
  }

  if (days.length > 0 && requestedUnits <= 0) {
    errors.push({
      code: 'ZERO_WORKING_DAYS',
      message: 'The selected date range contains zero working days.',
    });
  }

  if (requestedUnits > 0 && requestedUnits < input.policyLeaveType.minDuration) {
    errors.push({
      code: 'BELOW_MIN_DURATION',
      message: `Minimum duration for ${input.leaveType.name} is ${input.policyLeaveType.minDuration} day(s).`,
    });
  }

  if (input.policyLeaveType.maxDuration !== null && requestedUnits > input.policyLeaveType.maxDuration) {
    errors.push({
      code: 'EXCEEDS_MAX_DURATION',
      message: `Maximum duration per request for ${input.leaveType.name} is ${input.policyLeaveType.maxDuration} day(s).`,
    });
  }

  if (
    input.policyLeaveType.maxConsecutiveDays !== null &&
    calendarDays > input.policyLeaveType.maxConsecutiveDays
  ) {
    errors.push({
      code: 'EXCEEDS_MAX_CONSECUTIVE_DAYS',
      message: `Maximum consecutive calendar span for ${input.leaveType.name} is ${input.policyLeaveType.maxConsecutiveDays} day(s).`,
    });
  }

  const isWfhWithoutQuota =
    input.leaveType.category === 'WFH' &&
    input.policyLeaveType.annualEntitlement === 0 &&
    !input.leaveType.allowNegativeBalance;

  const deductibleUnits = isWfhWithoutQuota ? 0 : requestedUnits;

  const maxNegative = input.leaveType.allowNegativeBalance ? input.policyLeaveType.maxNegativeBalance : 0;
  const projectedBalanceAfter = round3(input.currentAvailableBalance - deductibleUnits);

  if (deductibleUnits > 0 && projectedBalanceAfter < -maxNegative) {
    errors.push({
      code: 'INSUFFICIENT_BALANCE',
      message: `Available balance (${input.currentAvailableBalance.toFixed(3)}) is insufficient for ${deductibleUnits.toFixed(3)} day(s)${
        maxNegative > 0 ? ` (negative limit -${maxNegative})` : ''
      }.`,
    });
  }

  const attachmentRequiredForRequest =
    input.leaveType.attachmentRequired &&
    (input.leaveType.attachmentThresholdDays === null ||
      requestedUnits >= input.leaveType.attachmentThresholdDays);

  if (attachmentRequiredForRequest && input.hasAttachment === false) {
    warnings.push(
      `Supporting attachment is required before submitting ${input.leaveType.name} for ${requestedUnits} day(s).`,
    );
  }

  const leaveYearBounds = computeLeaveYearBounds(
    input.startDate,
    input.policyVersion.leaveYearType,
    input.policyVersion.leaveYearStartMonth,
  );

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    timezone: tz,
    leaveYear: leaveYearBounds.leaveYear,
    calendarDays,
    workingDays,
    weekendDays,
    holidayDays,
    sandwichDays,
    requestedUnits,
    deductibleUnits,
    attachmentRequiredForRequest,
    availableBalanceBefore: round3(input.currentAvailableBalance),
    projectedBalanceAfter,
    days,
  };
}
