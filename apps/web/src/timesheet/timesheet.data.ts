import { firstDayOf, lastDayOf } from "@tid/calendar/calendarMonth";
import { timeEntries } from "@tid/db/schema";
import { and, eq } from "drizzle-orm";
import type { User } from "../domain/users/user";
import { listCurrentPeople } from "../domain/users/user.data";
import { database } from "../framework/database";
import { inMonth } from "../framework/monthCondition";
import { isLockedOn } from "../monthClose/monthLock.data";
import { offeredTo, onBillableAssignment, userTasks } from "./loggableTasks";

/**
 * The user's entries in the month, the tasks the timesheet offers them, those it shows unasked
 * unless `showBillableAssignments` is false, and whether the month is locked.
 */
export async function loadTimesheet(
  user: Pick<User, "id" | "orgId">,
  month: Temporal.PlainYearMonth,
  showBillableAssignments: boolean,
) {
  const from = firstDayOf(month);
  const till = lastDayOf(month);
  const [entries, assignedTasks, tasks, locked] = await Promise.all([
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
  ]);
  return { tasks, entries, assignedTaskIds: assignedTasks.map((task) => task.id), locked };
}

/**
 * Whose timesheets the viewer may pick: everyone in their organization, if they manage it, with
 * the open timesheet's owner even if they have left. Undefined for anyone else, who has only their own.
 */
export const listTeammates = async (viewer: User, owner: Pick<User, "id">) =>
  viewer.isManager
    ? { viewerId: viewer.id, people: await listCurrentPeople([owner.id], viewer.orgId) }
    : undefined;
