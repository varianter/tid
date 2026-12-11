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
import { database } from "../framework/database";
import { postForm, requestAsUser, type UserRow } from "../testing/loggedInUser";
import { onlyRow, organizationIdBySlug } from "../testing/rows";
import { timesheet } from "./timesheet.routes";
import { teammateTimesheetPath } from "./timesheet.url";

let manager: UserRow;
let teammate: UserRow;
let otherManager: UserRow;
let taskId: number;

// A month ahead, so no lock or month's end gets in the way.
const month = thisMonthInOslo().add({ months: 1 });
const day = firstDayOf(month);

const mount = (app: Parameters<Parameters<typeof requestAsUser>[1]>[0]) =>
  app.route("/timesheet", timesheet);

const request = (user: UserRow, path: string, init?: RequestInit) =>
  requestAsUser(user, mount, path, init);

const logHours = (as: UserRow, timesheetPath: string) =>
  request(
    as,
    `${timesheetPath}/month/${month}/cells`,
    postForm({ taskId: String(taskId), date: day.toString(), hours: "7,5" }),
  );

const loggedBy = async () =>
  (await database.select({ userId: timeEntries.userId }).from(timeEntries)).map(
    ({ userId }) => userId,
  );

beforeEach(async () => {
  await rebuildDatabase(database);
  const osloId = await organizationIdBySlug("oslo");
  [manager, teammate, otherManager] = (await database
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
  const client = onlyRow(await database.insert(clients).values({ name: "Variant" }).returning());
  const project = onlyRow(
    await database
      .insert(projects)
      .values({ clientId: client.id, code: "INT", name: "Internal", billing: "non_billable" })
      .returning(),
  );
  await database
    .insert(projectOrganizations)
    .values({ projectId: project.id, orgId: osloId, openToMembers: true });
  taskId = onlyRow(
    await database.insert(tasks).values({ projectId: project.id, name: "Admin" }).returning(),
  ).id;
});

test("a manager registers hours on a teammate's timesheet, which stays theirs", async () => {
  const kari = teammateTimesheetPath(teammate.id);
  const page = await (await request(manager, `${kari}/month/${month}`)).text();
  expect(page).toContain("Timesheet for Kari");
  expect(page).toContain(`${kari}/month/${month.add({ months: 1 })}`);
  expect(page).toContain(`${kari}/month/${month}/cell`);

  const saved = await logHours(manager, kari);
  expect(saved.status).toBe(303);
  expect(saved.headers.get("location")).toBe(`${kari}/month/${month}`);
  expect(await loggedBy()).toEqual([teammate.id]);

  const inPlace = await request(
    manager,
    `${kari}/month/${month}/cell`,
    postForm({ taskId: String(taskId), date: day.add({ days: 1 }).toString(), hours: "1" }),
  );
  expect(inPlace.status).toBe(200);
  expect(await loggedBy()).toEqual([teammate.id, teammate.id]);
});

test("your own timesheet saves your hours, beside a teammate's", async () => {
  await logHours(manager, teammateTimesheetPath(teammate.id));
  await logHours(manager, "/timesheet");
  expect((await loggedBy()).sort()).toEqual([manager.id, teammate.id].sort());
});

test("the teammate picker leads to the chosen timesheet's address", async () => {
  const picked = await request(
    manager,
    `/timesheet/month/${month}?weekends=on&add=${taskId}&teammate=${teammate.id}`,
  );
  expect(picked.headers.get("location")).toBe(
    `${teammateTimesheetPath(teammate.id)}/month/${month}?weekends=on`,
  );
  const yourself = await request(
    manager,
    `${teammateTimesheetPath(teammate.id)}/month/${month}?teammate=${manager.id}`,
  );
  expect(yourself.headers.get("location")).toBe(`/timesheet/month/${month}`);
  const ownId = await request(manager, `${teammateTimesheetPath(manager.id)}/month/${month}`);
  expect(ownId.headers.get("location")).toBe(`/timesheet/month/${month}`);
});

test("only managers of the teammate's organization open or change their timesheet", async () => {
  const kari = teammateTimesheetPath(teammate.id);
  expect((await request(otherManager, `${kari}/month/${month}`)).status).toBe(403);
  expect((await logHours(otherManager, kari)).status).toBe(403);
  const henrik = teammateTimesheetPath(manager.id);
  expect((await request(teammate, `${henrik}/month/${month}`)).status).toBe(403);
  expect((await logHours(teammate, henrik)).status).toBe(403);
  expect(await loggedBy()).toEqual([]);

  expect(await (await request(manager, `/timesheet/month/${month}`)).text()).toContain("Teammate");
  expect(await (await request(teammate, `/timesheet/month/${month}`)).text()).not.toContain(
    "Teammate",
  );
});
