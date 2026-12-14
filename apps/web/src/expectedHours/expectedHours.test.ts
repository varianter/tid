import { beforeEach, expect, test } from "bun:test";
import { firstDayOf } from "@tid/calendar/calendarMonth";
import { thisMonthInOslo } from "@tid/calendar/osloClock";
import { rebuildDatabase } from "@tid/db/client";
import {
  clients,
  projectOrganizations,
  projects,
  tasks,
  timeEntries,
  userRoles,
  users,
} from "@tid/db/schema";
import { eq } from "drizzle-orm";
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

const setExpectedHours = (expectedHours: string, as = manager) =>
  requestAsUser(as, mount, expectedHoursPath(cleaner.id), postForm({ expectedHours }));

const storedFlag = async () =>
  onlyRow(
    await database
      .select({ fullDaysExpected: users.fullDaysExpected })
      .from(users)
      .where(eq(users.id, cleaner.id)),
  ).fullDaysExpected;

/** An hour of cleaning next month, so the timesheet has a row and shows the month's hours. */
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

test("someone without expected hours is never missing any, on any page", async () => {
  expect(await storedFlag()).toBe(true);
  const response = await setExpectedHours("none");
  expect(response.headers.get("location")).toBe(consultantPath(cleaner.id));
  expect(await flashLeftBy(response)).toEqual({ title: "Changes saved" });
  expect(await storedFlag()).toBe(false);

  const consultantPage = await pageText(manager, consultantPath(cleaner.id, nextMonth));
  expect(consultantPage).toContain("No expected hours");

  const monthClosePage = await pageText(
    manager,
    consultantHoursUrl.path({ month: nextMonth, organization: "oslo" }),
  );
  expect(monthClosePage).toContain(">None<");
  expect(monthClosePage).toContain("Still lacks hours from 1 consultant");

  await logAnHourOfCleaning();
  const timesheetPage = await pageText(cleaner, `/timesheet/month/${nextMonth}`);
  expect(timesheetPage).not.toContain("data-overtime");
  expect(timesheetPage).not.toContain(">Expected<");
});

test("full days can be expected again", async () => {
  await setExpectedHours("none");
  await setExpectedHours("fullDays");
  expect(await storedFlag()).toBe(true);
  expect(await pageText(manager, consultantPath(cleaner.id))).not.toContain("No expected hours");
});

test("only the consultant's own managers may set their expected hours", async () => {
  expect((await setExpectedHours("none", otherManager)).status).toBe(403);
  expect((await setExpectedHours("none", cleaner)).status).toBe(403);
  expect(await storedFlag()).toBe(true);
  expect(await pageText(manager, consultantPath(cleaner.id))).toContain(
    expectedHoursPath(cleaner.id),
  );
  expect(await pageText(otherManager, consultantPath(cleaner.id))).not.toContain(
    expectedHoursPath(cleaner.id),
  );
});
