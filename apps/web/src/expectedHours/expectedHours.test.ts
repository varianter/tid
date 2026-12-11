import { beforeEach, expect, test } from "bun:test";
import { firstDayOf } from "@tid/calendar/calendarMonth";
import { formatMonth } from "@tid/calendar/dateDisplay";
import { thisMonthInOslo } from "@tid/calendar/osloClock";
import { rebuildDatabase } from "@tid/db/client";
import {
  clients,
  fixedMonthlyHours,
  monthLocks,
  projectOrganizations,
  projects,
  tasks,
  timeEntries,
  userRoles,
  users,
} from "@tid/db/schema";
import { formatTotalHours } from "@tid/elements/hours";
import type { Hono } from "hono";
import { consultants } from "../consultants/consultants.routes";
import { consultantPath } from "../consultants/consultants.url";
import type { UserEnv } from "../domain/users/user";
import { database } from "../framework/database";
import { monthClose } from "../monthClose/monthClose.routes";
import { consultantHoursUrl } from "../monthClose/monthClose.url";
import { flashLeftBy } from "../testing/flash";
import { postForm, requestAsUser, type UserRow } from "../testing/loggedInUser";
import { onlyRow, organizationIdBySlug } from "../testing/rows";
import { timesheet } from "../timesheet/timesheet.routes";
import { expectedHoursRoutes } from "./expectedHours.routes";
import { expectedHoursPath } from "./expectedHours.url";

let manager: UserRow;
let cleaner: UserRow;
let otherManager: UserRow;

// A month ahead, so month close expects the whole month rather than what's due by today.
const nextMonth = thisMonthInOslo().add({ months: 1 });

const mount = (app: Hono<UserEnv>) =>
  app
    .route("/consultants/:userId/expected-hours", expectedHoursRoutes)
    .route("/consultants", consultants)
    .route("/month-close", monthClose)
    .route("/timesheet", timesheet);

const pageText = async (user: UserRow, path: string) =>
  (await requestAsUser(user, mount, path)).text();

const setExpectedHours = (fields: Record<string, string>, as = manager) =>
  requestAsUser(as, mount, expectedHoursPath(cleaner.id), postForm(fields));

const fixedFrom = (month: Temporal.PlainYearMonth, hours: string) =>
  setExpectedHours({ expectedHours: "fixed", hours, fromMonth: month.toString() });

const storedHours = async () =>
  (await database.select().from(fixedMonthlyHours))
    .map(({ fromMonth, minutes }) => ({ fromMonth: fromMonth.toString(), minutes }))
    .sort((a, b) => a.fromMonth.localeCompare(b.fromMonth));

/** An hour of cleaning next month, so the timesheet has a row and shows what's expected. */
async function logAnHourOfCleaning() {
  const client = onlyRow(await database.insert(clients).values({ name: "Variant" }).returning());
  const project = onlyRow(
    await database
      .insert(projects)
      .values({ clientId: client.id, code: "INT", name: "Cleaning", billing: "non_billable" })
      .returning(),
  );
  await database
    .insert(projectOrganizations)
    .values({ projectId: project.id, orgId: cleaner.orgId, openToMembers: true });
  const task = onlyRow(
    await database.insert(tasks).values({ projectId: project.id, name: "Cleaning" }).returning(),
  );
  await database
    .insert(timeEntries)
    .values({ userId: cleaner.id, taskId: task.id, spentOn: firstDayOf(nextMonth), minutes: 60 });
}

beforeEach(async () => {
  await rebuildDatabase(database);
  const osloId = await organizationIdBySlug("oslo");
  [manager, cleaner, otherManager] = (await database
    .insert(users)
    .values([
      { name: "Henrik", email: "henrik@variant.no", orgId: osloId },
      { name: "Kari", email: "kari@variant.no", orgId: osloId },
      { name: "Bodil", email: "bodil@variant.no", orgId: await organizationIdBySlug("bergen") },
    ])
    .returning()) as [UserRow, UserRow, UserRow];
  await database.insert(userRoles).values([
    { userId: manager.id, role: "manager" },
    { userId: otherManager.id, role: "manager" },
  ]);
});

test("a manager fixes a consultant's hours a month, which the timesheet, consultant page and month close expect", async () => {
  const response = await fixedFrom(nextMonth, "40");
  expect(response.headers.get("location")).toBe(consultantPath(cleaner.id, nextMonth));
  expect(await flashLeftBy(response)).toEqual({ title: "Changes saved" });
  expect(await storedHours()).toEqual([{ fromMonth: nextMonth.toString(), minutes: 40 * 60 }]);

  const fortyHours = formatTotalHours(40 * 60);
  const consultantPage = await pageText(manager, consultantPath(cleaner.id, nextMonth));
  expect(consultantPage).toContain(fortyHours);
  expect(consultantPage).toContain("Fixed hours a month");

  const monthClosePage = await pageText(
    manager,
    consultantHoursUrl.path({ month: nextMonth, organization: "oslo" }),
  );
  expect(monthClosePage).toContain("Fixed</span>");
  expect(monthClosePage).toContain(fortyHours);

  await logAnHourOfCleaning();
  const timesheetPage = await pageText(cleaner, `/timesheet/month/${nextMonth}`);
  expect(timesheetPage).toContain(`data-expected-minutes="${40 * 60}"`);
});

test("a change replaces later ones, and a month can go back to the calendar", async () => {
  await fixedFrom(nextMonth, "40");
  await setExpectedHours({
    expectedHours: "calendar",
    hours: "",
    fromMonth: nextMonth.add({ months: 2 }).toString(),
  });
  const form = await pageText(manager, expectedHoursPath(cleaner.id));
  expect(form).toContain(`From ${formatMonth(nextMonth)}: ${formatTotalHours(40 * 60)} a month`);
  expect(form).toContain(
    `From ${formatMonth(nextMonth.add({ months: 2 }))}: ${formatTotalHours(450)} each workday`,
  );

  await fixedFrom(nextMonth.add({ months: 1 }), "37,5");
  expect(await storedHours()).toEqual([
    { fromMonth: nextMonth.toString(), minutes: 40 * 60 },
    { fromMonth: nextMonth.add({ months: 1 }).toString(), minutes: 37.5 * 60 },
  ]);
});

test("expected hours can't change in or before a locked month", async () => {
  await database
    .insert(monthLocks)
    .values({ orgId: manager.orgId, month: nextMonth, lockedBy: manager.id });
  const response = await fixedFrom(thisMonthInOslo(), "40");
  expect(response.status).toBe(422);
  expect(await response.text()).toContain(`${formatMonth(nextMonth)} is locked`);
  expect(await storedHours()).toEqual([]);
});

test("fixed hours need a number of hours", async () => {
  const blank = await fixedFrom(nextMonth, "");
  expect(blank.status).toBe(422);
  expect(await blank.text()).toContain("Enter the hours they work a month");
  const words = await fixedFrom(nextMonth, "forty");
  expect(await words.text()).toContain("Enter hours, like 40 or 37,5");
  expect(await storedHours()).toEqual([]);
});

test("only the consultant's own managers may set their expected hours", async () => {
  expect((await requestAsUser(otherManager, mount, expectedHoursPath(cleaner.id))).status).toBe(
    403,
  );
  expect((await requestAsUser(cleaner, mount, expectedHoursPath(cleaner.id))).status).toBe(403);
  expect(await pageText(manager, consultantPath(cleaner.id))).toContain(
    expectedHoursPath(cleaner.id),
  );
  expect(await pageText(otherManager, consultantPath(cleaner.id))).not.toContain(
    expectedHoursPath(cleaner.id),
  );
});
