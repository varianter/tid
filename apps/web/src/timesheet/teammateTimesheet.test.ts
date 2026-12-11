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
import { cellsActionOf, monthWithQueryOf } from "./timesheet.url";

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

const monthOf = (owner: UserRow) => monthWithQueryOf(owner.id, month, "");

const logHours = (as: UserRow, owner: UserRow) =>
  request(
    as,
    cellsActionOf(owner.id, month, ""),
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
  const page = await (await request(manager, monthOf(teammate))).text();
  expect(page).toContain("Timesheet for Kari");
  expect(page).toContain(monthWithQueryOf(teammate.id, month.add({ months: 1 }), ""));
  expect(page).toContain(`${monthOf(teammate)}/cell`);

  const saved = await logHours(manager, teammate);
  expect(saved.status).toBe(303);
  expect(saved.headers.get("location")).toBe(monthOf(teammate));
  expect(await loggedBy()).toEqual([teammate.id]);

  const inPlace = await request(
    manager,
    `${monthOf(teammate)}/cell`,
    postForm({ taskId: String(taskId), date: day.add({ days: 1 }).toString(), hours: "1" }),
  );
  expect(inPlace.status).toBe(200);
  expect(await loggedBy()).toEqual([teammate.id, teammate.id]);
});

test("your own timesheet lives under your id, which links without one lead to", async () => {
  const page = await (await request(teammate, monthOf(teammate))).text();
  expect(page).toContain(">Timesheet<");
  await logHours(teammate, teammate);
  expect(await loggedBy()).toEqual([teammate.id]);

  const shared = await request(teammate, `/timesheet/month/${month}?weekends=on`);
  expect(shared.headers.get("location")).toBe(monthWithQueryOf(teammate.id, month, "?weekends=on"));
  expect((await request(teammate, "/timesheet")).headers.get("location")).toStartWith(
    `/timesheet/${teammate.id}/month/`,
  );
});

test("the teammate picker leads to the chosen timesheet's address", async () => {
  const picked = await request(
    manager,
    `${monthOf(manager)}?weekends=on&add=${taskId}&teammate=${teammate.id}`,
  );
  expect(picked.headers.get("location")).toBe(monthWithQueryOf(teammate.id, month, "?weekends=on"));
  const back = await request(manager, `${monthOf(teammate)}?teammate=${manager.id}`);
  expect(back.headers.get("location")).toBe(monthOf(manager));
});

test("only managers of the teammate's organization open or change their timesheet", async () => {
  expect((await request(otherManager, monthOf(teammate))).status).toBe(403);
  expect((await logHours(otherManager, teammate)).status).toBe(403);
  expect((await request(teammate, monthOf(manager))).status).toBe(403);
  expect((await logHours(teammate, manager)).status).toBe(403);
  expect((await request(manager, monthWithQueryOf(999999, month, ""))).status).toBe(404);
  expect(await loggedBy()).toEqual([]);

  expect(await (await request(manager, monthOf(manager))).text()).toContain("Teammate");
  expect(await (await request(teammate, monthOf(teammate))).text()).not.toContain("Teammate");
});
