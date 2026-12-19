import { beforeEach, expect, test } from "bun:test";
import { formatMonth } from "@tid/calendar/dateDisplay";
import { thisMonthInOslo } from "@tid/calendar/osloClock";
import { tasks, timeEntries, users } from "@tid/db/schema";
import { formatTotalHours } from "@tid/elements/hours";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { database } from "../framework/database";
import { seedInvoicingMonth } from "../testing/invoicingMonth";
import { requestAsUser, type UserRow } from "../testing/loggedInUser";
import { onlyRow, organizationIdBySlug } from "../testing/rows";
import { reports } from "./reports.routes";
import { reportUrl } from "./reports.url";

let ola: UserRow;
let kari: UserRow;
let per: UserRow;

const october = Temporal.PlainYearMonth.from("2026-10");
const mount = (app: Hono<UserEnv>) => app.route("/reports", reports);
const request = (path: string) => requestAsUser(ola, mount, path);
const report = (consultants?: number[], tab: "overview" | "consultants" = "consultants") =>
  reportUrl.path({ organization: "oslo", month: october, tab, consultants });

// A name in the report's table, rather than in the consultant checklist.
const row = (name: string) => `fw-medium">${name}<`;

// October 2026 has 22 Norwegian workdays of 7.5 hours.
const monthOfCapacity = (people: number) => formatTotalHours(people * 22 * 450);

beforeEach(async () => {
  const seeded = await seedInvoicingMonth();
  ola = seeded.member;
  kari = onlyRow(
    await database
      .insert(users)
      .values({ name: "Kari", email: "kari@variant.no", orgId: await organizationIdBySlug("oslo") })
      .returning(),
  );
  per = onlyRow(await database.select().from(users).where(eq(users.email, "per@variant.no")));
  const internalTask = onlyRow(
    await database.select().from(tasks).where(eq(tasks.projectId, seeded.internalId)),
  );
  await database.insert(timeEntries).values({
    userId: kari.id,
    taskId: internalTask.id,
    spentOn: Temporal.PlainDate.from("2026-10-07"),
    minutes: 120,
  });
});

test("the consultants in the address narrow the whole report to them", async () => {
  const everyone = await (await request(report())).text();
  expect(everyone).toContain(row("Ola"));
  expect(everyone).toContain(monthOfCapacity(2));

  const onlyKari = await (await request(report([kari.id]))).text();
  expect(onlyKari).toContain(row("Kari"));
  expect(onlyKari).not.toContain(row("Ola"));
  expect(onlyKari).toContain(monthOfCapacity(1));
  expect(onlyKari).not.toContain(monthOfCapacity(2));
  // The checklist ticks who's shown, and offers the way back to everyone.
  expect(onlyKari).toMatch(new RegExp(`value="${kari.id}"[^>]*checked`));
  expect(onlyKari).toContain("Show everyone");

  const overview = await (await request(report([kari.id], "overview"))).text();
  expect(overview).toContain("Internal");
  expect(overview).not.toContain("Portal");
});

test("a choice of consultants has one short address, without anyone outside the organization", async () => {
  const both = [kari.id, ola.id].sort((a, b) => a - b);
  expect(report(both)).toContain(`consultants=${both[0]},${both[1]}`);
  // The checklist submits a name per ticked box, in any order.
  const ticked = report().replace(
    "tab=consultants",
    `tab=consultants&consultants=${both[1]}&consultants=${both[0]}&consultants=${both[1]}`,
  );
  expect((await request(ticked)).headers.get("location")).toBe(report(both));

  // Per is in Bergen, so the Oslo report drops him rather than show nothing.
  expect(
    (await request(report([kari.id, per.id].sort((a, b) => a - b)))).headers.get("location"),
  ).toBe(report([kari.id]));
  expect((await request(report([per.id]))).headers.get("location")).toBe(report());
});

test("a month named relative to today stays in the address, so a bookmark follows the calendar", async () => {
  for (const [word, month] of [
    ["current", thisMonthInOslo()],
    ["previous", thisMonthInOslo().subtract({ months: 1 })],
  ] as const) {
    const path = reportUrl.path({ organization: "oslo", month: word, tab: "consultants" });
    expect(path).toContain(`month=${word}`);
    const response = await request(path);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(formatMonth(month));
  }
  const picker = await (await request(report())).text();
  expect(picker).toContain("Current month");
  expect(picker).toContain(
    reportUrl
      .path({ organization: "oslo", month: "previous", tab: "consultants" })
      .replaceAll("&", "&amp;"),
  );
});
