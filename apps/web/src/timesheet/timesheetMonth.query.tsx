import { thisMonthInOslo } from "@tid/calendar/osloClock";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { UserEnv } from "../domain/users/user";
import type { MonthParamEnv } from "../framework/calendarParams";
import { hideBillableAssignmentsCookie } from "./billableAssignments";
import { MonthPage } from "./monthPage";
import { listTeammates, loadTimesheet } from "./timesheet.data";
import {
  monthPath,
  monthWithQueryOf,
  ownTimesheetPath,
  teammateTimesheetPath,
} from "./timesheet.url";
import type { TimesheetEnv } from "./timesheetOwner.middleware";

export const timesheetMonthRedirect = (c: Context<UserEnv & TimesheetEnv>) =>
  c.redirect(monthPath(thisMonthInOslo(), false, c.get("timesheetPath")));

/**
 * The teammate picker submits `?teammate=<id>`, which leads to their timesheet's own address.
 * Rows added for one person mean nothing on another's timesheet, so they're dropped.
 */
function switchTimesheet(c: Context<UserEnv & TimesheetEnv & MonthParamEnv>, teammate: string) {
  const userId = Number(teammate);
  const timesheetPath =
    userId === c.get("user").id ? ownTimesheetPath : teammateTimesheetPath(userId);
  const query = new URL(c.req.url).searchParams;
  query.delete("teammate");
  query.delete("add");
  return c.redirect(monthWithQueryOf(timesheetPath, c.get("month"), query.size ? `?${query}` : ""));
}

export const timesheetMonth = async (c: Context<UserEnv & TimesheetEnv & MonthParamEnv>) => {
  const teammate = c.req.query("teammate");
  if (teammate && /^\d+$/.test(teammate)) return switchTimesheet(c, teammate);
  const month = c.get("month");
  const owner = c.get("owner");
  const showBillableAssignments = getCookie(c, hideBillableAssignmentsCookie) === undefined;
  return c.render(
    <MonthPage
      month={month}
      owner={owner}
      timesheetPath={c.get("timesheetPath")}
      teammates={await listTeammates(c.get("user"), owner)}
      search={new URL(c.req.url).search}
      timesheet={await loadTimesheet(owner, month, showBillableAssignments)}
      showBillableAssignments={showBillableAssignments}
    />,
  );
};
