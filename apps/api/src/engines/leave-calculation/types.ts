import type {
  DayClassification,
  EmploymentStatus,
  HalfDaySession,
  HolidayType,
  LeaveCategory,
  LeaveYearType,
  PendingStrategy,
  ProrationMethod,
  RoundingMode,
  SandwichMode,
  ScheduleType,
} from '@elms/shared';

export interface WorkingDayRule {
  dayIndex: number;
  isWorking: boolean;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number;
  isHalfDay: boolean;
}

export interface WorkingScheduleInput {
  id: string;
  name: string;
  scheduleType: ScheduleType;
  hoursPerDay: number;
  cycleLengthDays: number;
  days: WorkingDayRule[];
}

export interface HolidayInput {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  holidayType: HolidayType;
  isHalfDay: boolean;
}

export interface LeaveTypeConfigInput {
  id: string;
  code: string;
  name: string;
  displayColor: string;
  category: LeaveCategory;
  isPaid: boolean;
  isActive: boolean;
  allowHalfDay: boolean;
  allowHourly: boolean;
  allowNegativeBalance: boolean;
  allowBackdated: boolean;
  attachmentRequired: boolean;
  attachmentThresholdDays: number | null;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null; // YYYY-MM-DD
}

export interface PolicyLeaveTypeRuleInput {
  id: string;
  annualEntitlement: number;
  minDuration: number;
  maxDuration: number | null;
  maxConsecutiveDays: number | null;
  advanceNoticeDays: number;
  bookingHorizonDays: number | null;
  probationEligible: boolean;
  maxNegativeBalance: number;
  backdateLimitDays: number | null;
  sandwichRule: { mode: SandwichMode };
  approvalWorkflowId: string | null;
}

export interface EmployeeCalculationContext {
  id: string;
  employmentStatus: EmploymentStatus;
  employmentTypeId: string;
  joiningDate: string; // YYYY-MM-DD
  probationEndDate: string | null; // YYYY-MM-DD
  lastWorkingDate: string | null; // YYYY-MM-DD
  timezone: string;
}

export interface ExistingLeaveRange {
  id: string;
  referenceNumber: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startHalf: HalfDaySession;
  endHalf: HalfDaySession;
  startTime: string | null;
  endTime: string | null;
  status: string;
}

export interface LeaveCalculationInput {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startHalf: HalfDaySession;
  endHalf: HalfDaySession;
  startTime?: string | null;
  endTime?: string | null;
  todayIso?: string; // Override for deterministic tests; defaults to today in employee timezone
  employee: EmployeeCalculationContext;
  workingSchedule: WorkingScheduleInput;
  holidays: HolidayInput[];
  leaveType: LeaveTypeConfigInput;
  policyVersion: {
    id: string;
    versionNumber: number;
    leaveYearType: LeaveYearType;
    leaveYearStartMonth: number;
    pendingStrategy: PendingStrategy;
  };
  policyLeaveType: PolicyLeaveTypeRuleInput;
  existingLeaves: ExistingLeaveRange[];
  currentAvailableBalance: number;
  hasAttachment?: boolean;
}

export interface CalculatedDayBreakdown {
  date: string; // YYYY-MM-DD
  dayType: DayClassification;
  unitValue: number;
  isHalfDay: boolean;
  hours: number | null;
  holidayName: string | null;
}

export interface LeaveCalculationResult {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
  warnings: string[];
  timezone: string;
  leaveYear: number;
  calendarDays: number;
  workingDays: number;
  weekendDays: number;
  holidayDays: number;
  sandwichDays: number;
  requestedUnits: number;
  deductibleUnits: number;
  attachmentRequiredForRequest: boolean;
  availableBalanceBefore: number;
  projectedBalanceAfter: number;
  days: CalculatedDayBreakdown[];
}

export interface ProrationInput {
  annualEntitlement: number;
  leaveYearStartIso: string;
  leaveYearEndIso: string;
  joiningDateIso: string;
  prorationMethod: ProrationMethod;
  joiningCutoffDay: number | null;
  roundingMode: RoundingMode;
}
