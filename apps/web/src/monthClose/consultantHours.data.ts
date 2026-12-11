import { firstDayOf } from "@tid/calendar/calendarMonth";
import { todayInOslo } from "@tid/calendar/osloClock";
import type { Country } from "@tid/calendar/publicHolidays";
import { projects, tasks, timeEntries, users } from "@tid/db/schema";
import { and, eq, gte, isNull, or, sql } from "drizzle-orm";
import { capacityMinutes, fixedMinutesIn } from "../domain/capacity/capacity";
import { loadFixedMonthlyHours } from "../domain/capacity/fixedMonthlyHours.data";
import { database } from "../framework/database";
import { inMonth } from "../framework/monthCondition";

export type ConsultantHours = {
  id: number;
  name: string;
  minutes: number;
  billableMinutes: number;
  expectedMinutes: number;
  /** Whether a manager fixed the consultant's hours this month, rather than the calendar. */
  hasFixedHours: boolean;
  missingMinutes: number;
};

/**
 * What each of the organization's consultants logged in `month` against what was expected of them,
 * by name. Consultants who left before the month are left out.
 */
export async function loadConsultantHours(
  organization: { id: number; country: Country; fullDayMinutes: number },
  month: Temporal.PlainYearMonth,
): Promise<ConsultantHours[]> {
  const first = firstDayOf(month);
  // Hours not yet due don't count as missing, so the current month only checks up to today.
  const today = todayInOslo();
  const dueUntil = month.equals(today.toPlainYearMonth()) ? today : null;

  const consultants = await database
    .select({
      id: users.id,
      name: users.name,
      lastDay: users.lastDay,
      minutes: sql`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
      billableMinutes:
        sql`coalesce(sum(${timeEntries.minutes}) filter (where ${projects.billing} <> 'non_billable'), 0)`.mapWith(
          Number,
        ),
    })
    .from(users)
    .leftJoin(
      timeEntries,
      and(eq(timeEntries.userId, users.id), inMonth(timeEntries.spentOn, month)),
    )
    .leftJoin(tasks, eq(tasks.id, timeEntries.taskId))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(eq(users.orgId, organization.id), or(isNull(users.lastDay), gte(users.lastDay, first))),
    )
    .groupBy(users.id)
    .orderBy(users.name);
  const fixedHoursByUser = await loadFixedMonthlyHours(consultants.map(({ id }) => id));

  return consultants.map((consultant) => {
    const fixedHours = fixedHoursByUser.get(consultant.id) ?? [];
    const until = [consultant.lastDay, dueUntil]
      .filter((day) => day !== null)
      .sort(Temporal.PlainDate.compare)[0];
    const expectedMinutes = capacityMinutes(
      month,
      organization.country,
      organization.fullDayMinutes,
      until,
      fixedHours,
    );
    return {
      id: consultant.id,
      name: consultant.name,
      minutes: consultant.minutes,
      billableMinutes: consultant.billableMinutes,
      expectedMinutes,
      hasFixedHours: fixedMinutesIn(fixedHours, month) !== null,
      missingMinutes: Math.max(expectedMinutes - consultant.minutes, 0),
    };
  });
}
