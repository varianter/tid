import { calendarFor } from "@tid/calendar";
import type { Country } from "@tid/calendar/publicHolidays";
import { users, type workingTime } from "@tid/db/schema";

export type WorkingTime = (typeof workingTime.enumValues)[number];

/** What expected hours need from a consultant's row, to spread into a select. */
export const expectedHoursColumns = {
  lastDay: users.lastDay,
  workingTime: users.workingTime,
};

type Workplace = { country: Country; fullDayMinutes: number };
type Consultant = { lastDay: Temporal.PlainDate | null; workingTime: WorkingTime };

/**
 * Minutes a consultant is expected to log in the month, up to their last day and `dueBy`, or null
 * when they work as needed.
 */
// ponytail: every workday counts as a full day. Leave is logged like work, so it stays expected;
// capacity for staffing, once we store leave, is this less their leave.
export function expectedMinutes(
  month: Temporal.PlainYearMonth,
  workplace: Workplace,
  consultant: Consultant,
  dueBy?: Temporal.PlainDate | null,
) {
  if (consultant.workingTime === "as_needed") return null;
  const until = [consultant.lastDay, dueBy].filter((day) => day != null);
  const workdays = calendarFor(workplace.country)
    .workdaysIn(month)
    .filter((day) => until.every((last) => Temporal.PlainDate.compare(day, last) <= 0));
  return workdays.length * workplace.fullDayMinutes;
}
