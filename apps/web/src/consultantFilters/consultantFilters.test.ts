import { beforeEach, expect, test } from "bun:test";
import { reportConsultantFilters, tasks, timeEntries, users } from "@tid/db/schema";
import { formatTotalHours } from "@tid/elements/hours";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { database } from "../framework/database";
import { reports } from "../reports/reports.routes";
import { flashLeftBy } from "../testing/flash";
import { seedInvoicingMonth } from "../testing/invoicingMonth";
import { postForm, requestAsUser, type UserRow } from "../testing/loggedInUser";
import { onlyRow, organizationIdBySlug } from "../testing/rows";
import { consultantFilters } from "./consultantFilters.routes";
import {
  deleteConsultantFilterPath,
  editConsultantFilterPath,
  newConsultantFilterPath,
} from "./consultantFilters.url";

let ola: UserRow;
let kari: UserRow;

const report = "/reports?organization=oslo&month=2026-10&tab=consultants";

const mount = (app: Hono<UserEnv>) =>
  app.route("/reports/consultant-filters", consultantFilters).route("/reports", reports);

const request = (user: UserRow, path: string, init?: RequestInit) =>
  requestAsUser(user, mount, path, init);

const reportText = async (user: UserRow, path: string) => (await request(user, path)).text();

const createFilter = (name: string, members: UserRow[], organization = "oslo", as = ola) =>
  request(
    as,
    newConsultantFilterPath(organization, report),
    postForm([
      ["name", name],
      ...members.map((member): [string, string] => ["userId", String(member.id)]),
    ]),
  );

const onlyFilterId = async () => onlyRow(await database.select().from(reportConsultantFilters)).id;

// October 2026 has 22 Norwegian workdays of 7.5 hours.
const monthOfCapacity = formatTotalHours(22 * 450);

beforeEach(async () => {
  const seeded = await seedInvoicingMonth();
  ola = seeded.member;
  kari = onlyRow(
    await database
      .insert(users)
      .values({ name: "Kari", email: "kari@variant.no", orgId: await organizationIdBySlug("oslo") })
      .returning(),
  );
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

test("a saved filter narrows the whole report to its consultants", async () => {
  const created = await createFilter("Cleaners", [kari]);
  expect(created.status).toBe(303);
  const filterId = await onlyFilterId();
  expect(created.headers.get("location")).toBe(`${report}&consultants=${filterId}`);
  expect(await flashLeftBy(created)).toEqual({ title: "Cleaners created" });

  const everyone = await reportText(ola, report);
  expect(everyone).toContain("Ola");
  expect(everyone).toContain(formatTotalHours(2 * 22 * 450));
  expect(everyone).toContain("Cleaners");

  const narrowed = await reportText(ola, `${report}&consultants=${filterId}`);
  expect(narrowed).toContain("Kari");
  expect(narrowed).not.toContain(">Ola<");
  expect(narrowed).toContain(monthOfCapacity);
  expect(narrowed).not.toContain(formatTotalHours(2 * 22 * 450));

  const overview = await reportText(
    ola,
    `/reports?organization=oslo&month=2026-10&tab=overview&consultants=${filterId}`,
  );
  expect(overview).toContain("Internal");
  expect(overview).not.toContain("Portal");
});

test("a filter can be renamed, given other consultants, and deleted", async () => {
  await createFilter("Cleaners", [kari]);
  const filterId = await onlyFilterId();
  const edited = await request(
    ola,
    editConsultantFilterPath(filterId, `${report}&consultants=${filterId}`),
    postForm([
      ["name", "Everyone"],
      ["userId", String(kari.id)],
      ["userId", String(ola.id)],
    ]),
  );
  expect(edited.headers.get("location")).toBe(`${report}&consultants=${filterId}`);
  const narrowed = await reportText(ola, `${report}&consultants=${filterId}`);
  expect(narrowed).toContain(">Ola<");
  expect(narrowed).toContain("Everyone");

  const deleted = await request(ola, deleteConsultantFilterPath(filterId, report), postForm({}));
  expect(deleted.headers.get("location")).toBe(report);
  expect(await flashLeftBy(deleted)).toEqual({ title: "Everyone deleted" });
  expect(await database.select().from(reportConsultantFilters)).toEqual([]);
});

test("a filter needs a name of its own and consultants from its organization", async () => {
  await createFilter("Cleaners", [kari]);
  const taken = await createFilter("cleaners", [ola]);
  expect(taken.status).toBe(422);
  const takenPage = await taken.text();
  expect(takenPage).toContain("You already have a filter by this name");
  // What was ticked stays ticked, so a fix to the name doesn't lose the choice.
  expect(takenPage).toMatch(new RegExp(`value="${ola.id}"[^>]*checked`));

  expect(await (await createFilter("Nobody", [])).text()).toContain(
    "Choose at least one consultant",
  );
  const [per] = await database.select().from(users).where(eq(users.email, "per@variant.no"));
  if (!per) throw new Error("Per is missing from the seed");
  expect(await (await createFilter("Bergen", [per])).text()).toContain("Choose again");
  expect(await database.select().from(reportConsultantFilters)).toHaveLength(1);
});

test("a filter is its owner's alone, and only for its organization", async () => {
  await createFilter("Cleaners", [kari]);
  const filterId = await onlyFilterId();

  const othersReport = await request(kari, `${report}&consultants=${filterId}`);
  expect(othersReport.headers.get("location")).toBe(report);
  expect(await reportText(kari, report)).not.toContain("Cleaners");
  expect((await request(kari, editConsultantFilterPath(filterId, report))).status).toBe(404);
  const deleteAsOther = await request(
    kari,
    deleteConsultantFilterPath(filterId, report),
    postForm({}),
  );
  expect(deleteAsOther.status).toBe(404);
  expect(await database.select().from(reportConsultantFilters)).toHaveLength(1);

  const bergen = "/reports?organization=bergen&month=2026-10&tab=consultants";
  expect((await request(ola, `${bergen}&consultants=${filterId}`)).headers.get("location")).toBe(
    bergen,
  );
});
