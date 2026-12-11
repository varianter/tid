import { Hono, type MiddlewareHandler } from "hono";
import type { UserEnv } from "../domain/users/user";
import { monthFromParam } from "../framework/calendarParams";
import { logHours, logHoursInPlace } from "./logHours.command";
import { showBillableAssignments } from "./showBillableAssignments.command";
import { timesheetMonth, timesheetMonthRedirect } from "./timesheetMonth.query";
import { ownTimesheet, type TimesheetEnv, teammateTimesheet } from "./timesheetOwner.middleware";

// `whose` covers only these pages' own paths. A bare `use(whose)` on your own timesheet would match
// a teammate's too, under the same `/timesheet`, and set its owner back to you.
const timesheetPages = (whose: MiddlewareHandler<UserEnv & TimesheetEnv>) =>
  new Hono<UserEnv & TimesheetEnv>()
    .use("/", whose)
    .use("/month/*", whose)
    .get("/", timesheetMonthRedirect)
    .get("/month/:month", monthFromParam, timesheetMonth)
    .post("/month/:month/cells", monthFromParam, logHours)
    .post("/month/:month/cell", monthFromParam, logHoursInPlace)
    .post("/month/:month/billable-assignments", monthFromParam, showBillableAssignments);

export const timesheet = new Hono<UserEnv>()
  .route("/:userId{[0-9]+}", timesheetPages(teammateTimesheet))
  .route("/", timesheetPages(ownTimesheet));
