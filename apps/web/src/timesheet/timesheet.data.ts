import { firstDayOf, lastDayOf } from "@tid/calendar/calendarMonth";
import { timeEntries } from "@tid/db/schema";
import { and, eq } from "drizzle-orm";
import { loadFixedMonthlyHours } from "../domain/capacity/fixedMonthlyHours.data";
import type { User } from "../domain/users/user";
import { database } from "../framework/database";
import { inMonth } from "../framework/monthCondition";
import { isLockedOn } from "../monthClose/monthLock.data";
import { offeredTo, onBillableAssignment, userTasks } from "./loggableTasks";

/**
 * The user's entries in the month, the tasks the timesheet offers them, those it shows unasked
 * unless `showBillableAssignments` is false, whether the month is locked, and the user's fixed
 * hours, if a manager set any.
 */
export async function loadTimesheet(
  user: Pick<User, "id" | "orgId">,
  month: Temporal.PlainYearMonth,
  showBillableAssignments: boolean,
) {
  const from = firstDayOf(month);
  const till = lastDayOf(month);
  const [entries, assignedTasks, tasks, locked, fixedHours] = await Promise.all([
    database
      .select({
        taskId: timeEntries.taskId,
        spentOn: timeEntries.spentOn,
        minutes: timeEntries.minutes,
      })
      .from(timeEntries)
      .where(and(eq(timeEntries.userId, user.id), inMonth(timeEntries.spentOn, month))),
    showBillableAssignments ? userTasks().where(onBillableAssignment(user.id, from)) : [],
    userTasks().where(offeredTo(user.id, from, till)),
    isLockedOn(user.orgId, from),
    loadFixedMonthlyHours([user.id]).then((byUser) => byUser.get(user.id) ?? []),
  ]);
  return {
    tasks,
    entries,
    assignedTaskIds: assignedTasks.map((task) => task.id),
    locked,
    fixedHours,
  };
}
