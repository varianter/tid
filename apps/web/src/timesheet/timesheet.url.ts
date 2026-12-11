import { thisMonthInOslo } from "@tid/calendar/osloClock";

/** Where your own timesheet lives. */
export const ownTimesheetPath = "/timesheet";

/** Where a teammate's timesheet lives, for the managers of their organization. */
export const teammateTimesheetPath = (userId: number) => `${ownTimesheetPath}/${userId}`;

// The current month opens on today, wherever the link comes from.
export const monthPath = (
  month: Temporal.PlainYearMonth,
  showWeekends: boolean,
  timesheetPath = ownTimesheetPath,
) =>
  `${timesheetPath}/month/${month}${showWeekends ? "?weekends=on" : ""}${month.equals(thisMonthInOslo()) ? "#today" : ""}`;

// The query rides along, so a save can return to the same view.
export const monthWithQueryOf = (
  timesheetPath: string,
  month: Temporal.PlainYearMonth,
  search: string,
) => `${timesheetPath}/month/${month}${search}`;

export const cellsActionOf = (
  timesheetPath: string,
  month: Temporal.PlainYearMonth,
  search: string,
) => `${timesheetPath}/month/${month}/cells${search}`;

export const cellActionOf = (
  timesheetPath: string,
  month: Temporal.PlainYearMonth,
  search: string,
) => `${timesheetPath}/month/${month}/cell${search}`;

export const billableAssignmentsActionOf = (
  timesheetPath: string,
  month: Temporal.PlainYearMonth,
  search: string,
) => `${timesheetPath}/month/${month}/billable-assignments${search}`;
