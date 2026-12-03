import { beforeAll, expect, test } from "bun:test";
import { organizations } from "@tid/db/schema";
import type { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { database } from "../framework/database";
import { seedInvoicingMonth } from "../testing/invoicingMonth";
import { requestAsUser, type UserRow } from "../testing/loggedInUser";
import { monthClose } from "./monthClose.routes";

let member: UserRow;

const mount = (app: Hono<UserEnv>) => app.route("/month-close", monthClose);
const requestAs = (user: UserRow, path: string) => requestAsUser(user, mount, path);

beforeAll(async () => {
  ({ member } = await seedInvoicingMonth());
});

// Every organization invoices, so everyone sees every country's projects.
test("the invoice data page lists every country's billable projects, fixed price too", async () => {
  const page = await (await requestAs(member, "/month-close/2026-10/invoice-data")).text();
  expect(page).toContain("Portal");
  expect(page).toContain("Bergen owned");
  expect(page).toContain("Swedish");
  expect(page).toContain("Fixed");
  expect(page).not.toContain("Internal");
  expect(page).not.toContain("Include fixed price");
});

// Per in Bergen worked on Oslo's Portal and Fixed, and Ola in Oslo on Stockholm's Swedish project.
test("an organization invoices each contract owner once for its consultants' hours on their projects", async () => {
  const page = await (await requestAs(member, "/month-close/2026-10/invoice-data")).text();
  const group = (organization: string, next?: string) =>
    page.slice(
      page.indexOf(`>${organization}</h2>`),
      next === undefined ? undefined : page.indexOf(`>${next}</h2>`),
    );

  const bergen = group("Bergen", "Oslo");
  expect(bergen).toContain("Variant Oslo AS");
  expect(bergen).toContain("OL-1 · Ærlig Øl");
  expect(bergen).toContain("OL-2 · Ærlig Øl");
  expect(bergen.match(/subcontracts\/bergen\/oslo\/pdf/g)).toHaveLength(1);

  const oslo = group("Oslo", "Stockholm");
  expect(oslo).toContain("Variant Stockholm AB");
  expect(oslo).toContain("/invoice-data/subcontracts/oslo/stockholm/pdf");

  expect(group("Stockholm")).not.toContain("/subcontracts/");
});

test("the invoice data page warns while an organization's month is open", async () => {
  const page = await (await requestAs(member, "/month-close/2026-10/invoice-data")).text();
  // No one has locked October, so every organization is open.
  const count = (await database.select().from(organizations)).length;
  expect(page).toContain(`${count} of ${count} organizations haven&#39;t locked October 2026`);
});
