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
import { workingTimeRoutes } from "./workingTime.routes";
import { workingTimePath } from "./workingTime.url";

let manager: UserRow;
let cleaner: UserRow;
let otherManager: UserRow;

// A month ahead, so month close expects the whole month rather than what's due by today.
const nextMonth = thisMonthInOslo().add({ months: 1 });

const mount = (app: Hono<UserEnv>) =>
  app
    .route("/consultants/:userId/working-time", workingTimeRoutes)
    .route("/consultants", consultants)
    .route("/month-close", monthClose)
    .route("/timesheet", timesheet);

const pageText = async (user: UserRow, path: string) =>
  (await requestAsUser(user, mount, path)).text();

const setWorkingTime = (workingTime: string, as = manager) =>
  requestAsUser(as, mount, workingTimePath(cleaner.id), postForm({ workingTime }));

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

test("someone working as needed is never missing hours, on any page", async () => {
  const response = await setWorkingTime("as_needed");
  expect(response.headers.get("location")).toBe(consultantPath(cleaner.id));
  expect(await flashLeftBy(response)).toEqual({ title: "Changes saved" });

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

test("someone working as needed can go back to full time", async () => {
  await setWorkingTime("as_needed");
  await setWorkingTime("full_time");
  const consultantPage = await pageText(manager, consultantPath(cleaner.id));
  expect(consultantPage).not.toContain("No expected hours");
});

test("only the consultant's own managers may set their working time", async () => {
  expect((await setWorkingTime("as_needed", otherManager)).status).toBe(403);
  expect((await setWorkingTime("as_needed", cleaner)).status).toBe(403);
  const consultantPage = await pageText(manager, consultantPath(cleaner.id));
  expect(consultantPage).not.toContain("No expected hours");
  expect(consultantPage).toContain(workingTimePath(cleaner.id));
  expect(await pageText(otherManager, consultantPath(cleaner.id))).not.toContain(
    workingTimePath(cleaner.id),
  );
});
