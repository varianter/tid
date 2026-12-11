import { formatMonth } from "@tid/calendar/dateDisplay";
import { tasks, timeEntries } from "@tid/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { User, UserEnv } from "../domain/users/user";
import type { MonthParamEnv } from "../framework/calendarParams";
import { database } from "../framework/database";
import { isLockedOn, isMonthLockedError } from "../monthClose/monthLock.data";
import { hideBillableAssignmentsCookie } from "./billableAssignments";
import { loggableBy, userTasks } from "./loggableTasks";
import { MonthPage } from "./monthPage";
import { listTeammates, loadTimesheet } from "./timesheet.data";
import { cellsActionOf, monthWithQueryOf } from "./timesheet.url";
import { cellFields, cellHours, hoursHint, TimesheetCell } from "./timesheetCell";
import type { TimesheetEnv } from "./timesheetOwner.middleware";

const entryOn = (userId: number, taskId: number, spentOn: Temporal.PlainDate) =>
  and(
    eq(timeEntries.userId, userId),
    eq(timeEntries.taskId, taskId),
    eq(timeEntries.spentOn, spentOn),
  );

/** Stores the cell's minutes, deleting the entry when they're zero. */
async function saveCell(
  userId: number,
  taskId: number,
  spentOn: Temporal.PlainDate,
  minutes: number,
) {
  if (minutes === 0) {
    await database.delete(timeEntries).where(entryOn(userId, taskId, spentOn));
    return;
  }
  // New entries are priced here; only moving an entry to another task reprices it later.
  const rate = sql`entry_rate(${userId}, ${taskId}, ${spentOn.toString()})`;
  await database
    .insert(timeEntries)
    .values({
      userId,
      taskId,
      spentOn,
      minutes,
      rate: sql`(select rate from ${rate})`,
      currency: sql`(select currency from ${rate})`,
    })
    .onConflictDoUpdate({
      target: [timeEntries.userId, timeEntries.taskId, timeEntries.spentOn],
      set: { minutes },
    });
}

/**
 * The cell a save posted, once the timesheet's owner may log on its task, or the response refusing it.
 * The hours are left to the caller, since each save answers them its own way.
 */
async function readPostedCell(c: Context<UserEnv & TimesheetEnv & MonthParamEnv>) {
  const owner = c.get("owner");
  const body = await c.req.parseBody();
  const cell = cellFields.safeParse(body);
  if (!cell.success) throw new HTTPException(400, { message: "Bad request" });
  const [task] = await userTasks().where(and(eq(tasks.id, cell.data.taskId), loggableBy(owner.id)));
  // The grid only offers loggable tasks, so this is a stale or hand-made request.
  if (!task) throw new HTTPException(403, { message: `${owner.name} isn't on this project` });
  return { owner, task, day: cell.data.date, hours: body.hours };
}

/** Saves the hours as minutes, or says why they can't be: what was typed and what's wrong. */
async function saveHours(owner: User, taskId: number, day: Temporal.PlainDate, hours: unknown) {
  const typed = typeof hours === "string" ? hours : "";
  const minutes = cellHours.safeParse(hours);
  if (!minutes.success) {
    return { error: { typed, message: minutes.error.issues[0]?.message ?? hoursHint } };
  }
  try {
    await saveCell(owner.id, taskId, day, minutes.data);
  } catch (error) {
    if (!isMonthLockedError(error)) throw error;
    return { error: { typed, message: `${formatMonth(day.toPlainYearMonth())} is locked` } };
  }
  return { minutes: minutes.data };
}

// Saves from a page without the timesheet element: the whole month comes back.
export const logHours = async (c: Context<UserEnv & TimesheetEnv & MonthParamEnv>) => {
  const month = c.get("month");
  const cell = await readPostedCell(c);
  const { owner, task, day } = cell;
  const saved = await saveHours(owner, task.id, day, cell.hours);
  if (saved.error) {
    const showBillableAssignments = getCookie(c, hideBillableAssignmentsCookie) === undefined;
    c.status(422);
    return c.render(
      <MonthPage
        month={month}
        owner={owner}
        timesheetPath={c.get("timesheetPath")}
        teammates={await listTeammates(c.get("user"), owner)}
        search={new URL(c.req.url).search}
        timesheet={await loadTimesheet(owner, month, showBillableAssignments)}
        showBillableAssignments={showBillableAssignments}
        error={{ taskId: task.id, day, ...saved.error }}
      />,
    );
  }
  const query = new URL(c.req.url).searchParams;
  // A cleared row would otherwise vanish when it held the task's last entry this month.
  if (saved.minutes === 0 && !query.getAll("add").includes(String(task.id))) {
    query.append("add", String(task.id));
  }
  return c.redirect(
    monthWithQueryOf(c.get("timesheetPath"), month, query.size ? `?${query}` : ""),
    303,
  );
};

// Saves from the timesheet element: only the cell comes back, as stored, for it to swap in.
export const logHoursInPlace = async (c: Context<UserEnv & TimesheetEnv & MonthParamEnv>) => {
  const month = c.get("month");
  const cell = await readPostedCell(c);
  const { owner, task, day } = cell;
  const { error } = await saveHours(owner, task.id, day, cell.hours);
  const [stored] = await database
    .select({ minutes: timeEntries.minutes })
    .from(timeEntries)
    .where(entryOn(owner.id, task.id, day));
  return c.html(
    <TimesheetCell
      task={task}
      day={day}
      minutes={stored?.minutes ?? 0}
      action={cellsActionOf(c.get("timesheetPath"), month, new URL(c.req.url).search)}
      error={error}
      // A save refused by a new lock leaves the cell read-only, like the rest of the month.
      locked={error ? await isLockedOn(owner.orgId, day) : false}
    />,
    error ? 422 : 200,
  );
};
