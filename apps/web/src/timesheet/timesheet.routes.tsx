import { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { monthFromParam } from "../framework/calendarParams";
import { logHours, logHoursInPlace } from "./logHours.command";
import { showBillableAssignments } from "./showBillableAssignments.command";
import {
  ownMonthRedirect,
  ownTimesheetRedirect,
  timesheetMonth,
  timesheetMonthRedirect,
} from "./timesheetMonth.query";
import { type TimesheetEnv, timesheetOwner } from "./timesheetOwner.middleware";

const timesheetPages = new Hono<UserEnv & TimesheetEnv>()
  .use(timesheetOwner)
  .get("/", timesheetMonthRedirect)
  .get("/month/:month", monthFromParam, timesheetMonth)
  .post("/month/:month/cells", monthFromParam, logHours)
  .post("/month/:month/cell", monthFromParam, logHoursInPlace)
  .post("/month/:month/billable-assignments", monthFromParam, showBillableAssignments);

export const timesheet = new Hono<UserEnv>()
  .get("/", ownTimesheetRedirect)
  .get("/month/:month", monthFromParam, ownMonthRedirect)
  .route("/:userId{[0-9]+}", timesheetPages);
