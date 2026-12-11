import { calendarFor } from "@tid/calendar";
import type { Country } from "@tid/calendar/publicHolidays";

/** Hours a month a manager set for a consultant from `fromMonth`, or back to the calendar (null). */
export type FixedMonthlyHours = { fromMonth: Temporal.PlainYearMonth; minutes: number | null };

/** The fixed minutes that apply in `month`, or null when the calendar decides. */
export function fixedMinutesIn(fixedHours: FixedMonthlyHours[], month: Temporal.PlainYearMonth) {
  const latest = fixedHours
    .filter((fixed) => Temporal.PlainYearMonth.compare(fixed.fromMonth, month) <= 0)
    .sort((a, b) => Temporal.PlainYearMonth.compare(b.fromMonth, a.fromMonth))[0];
  return latest?.minutes ?? null;
}

/**
 * Minutes a consultant is expected to work in the month, up to and including `until`: a full day
 * per workday, or their fixed hours. Fixed hours count by the share of the month's workdays up to
 * `until`, so they fall due through the month like everyone else's.
 */
// ponytail: every workday counts as a full day; subtract leave once we store it.
export function capacityMinutes(
  month: Temporal.PlainYearMonth,
  country: Country,
  fullDayMinutes: number,
  until?: Temporal.PlainDate | null,
  fixedHours: FixedMonthlyHours[] = [],
) {
  const workdays = calendarFor(country).workdaysIn(month);
  const counted = workdays.filter((day) => !until || Temporal.PlainDate.compare(day, until) <= 0);
  const fixedMinutes = fixedMinutesIn(fixedHours, month);
  if (fixedMinutes === null) return counted.length * fullDayMinutes;
  if (workdays.length === 0) return 0;
  return Math.round((fixedMinutes * counted.length) / workdays.length);
}
