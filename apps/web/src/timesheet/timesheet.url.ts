import { thisMonthInOslo } from "@tid/calendar/osloClock";

// Each person's timesheet lives under their id. `/timesheet` without one leads to your own.
const timesheetOf = (userId: number) => `/timesheet/${userId}`;

// The current month opens on today, wherever the link comes from.
export const monthPath = (userId: number, month: Temporal.PlainYearMonth, showWeekends: boolean) =>
  `${timesheetOf(userId)}/month/${month}${showWeekends ? "?weekends=on" : ""}${month.equals(thisMonthInOslo()) ? "#today" : ""}`;

// The query rides along, so a save can return to the same view.
export const monthWithQueryOf = (userId: number, month: Temporal.PlainYearMonth, search: string) =>
  `${timesheetOf(userId)}/month/${month}${search}`;

export const cellsActionOf = (userId: number, month: Temporal.PlainYearMonth, search: string) =>
  `${timesheetOf(userId)}/month/${month}/cells${search}`;

export const cellActionOf = (userId: number, month: Temporal.PlainYearMonth, search: string) =>
  `${timesheetOf(userId)}/month/${month}/cell${search}`;

export const billableAssignmentsActionOf = (
  userId: number,
  month: Temporal.PlainYearMonth,
  search: string,
) => `${timesheetOf(userId)}/month/${month}/billable-assignments${search}`;
