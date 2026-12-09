import { beforeAll, expect, test } from "bun:test";
import { unzipSync } from "fflate";
import type { Hono } from "hono";
import type { UserEnv } from "../domain/users/user";
import { seedInvoicingMonth } from "../testing/invoicingMonth";
import { requestAsUser, type UserRow } from "../testing/loggedInUser";
import { invoiceData } from "./invoiceData.routes";
import { toSubcontractorInvoiceData } from "./invoiceDataPdf";

let member: UserRow;
let portalId: number;
let internalId: number;

const mount = (app: Hono<UserEnv>) => app.route("/invoice-data", invoiceData);
const requestAs = (user: UserRow, path: string) => requestAsUser(user, mount, path);

const isPdf = (bytes: Uint8Array) => new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";

beforeAll(async () => {
  ({ member, portalId, internalId } = await seedInvoicingMonth());
});

test("one project's invoice data downloads as a PDF named after its code", async () => {
  const response = await requestAs(member, `/invoice-data/${portalId}/pdf?month=2026-10`);
  expect(response.headers.get("Content-Type")).toBe("application/pdf");
  expect(response.headers.get("Content-Disposition")).toContain('filename="OL-1.pdf"');
  expect(isPdf(await response.bytes())).toBe(true);
});

// Byte for byte, since it replaces the legacy system's export, whatever reads it.
test("one project's entries download as a CSV shaped like the legacy export", async () => {
  const response = await requestAs(member, `/invoice-data/${portalId}/csv?month=2026-10`);
  expect(response.headers.get("Content-Disposition")).toContain('filename="OL-1.csv"');
  // Kept, since `text()` would drop the BOM.
  const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.bytes());
  expect(csv).toBe(
    [
      "\uFEFFProjectCode;ProjectName;SpentDate;User;Task;Hours;Amount",
      "OL-1;Portal;06.10.2026;Per;Build;1;0",
      "OL-1;Portal;05.10.2026;Ola;Build;7,5;11250",
    ].join("\n"),
  );
});

// Per in Bergen worked on Oslo's Portal and Fixed, so Bergen invoices Oslo for his hours on both.
test("a subcontractor's CSV holds its own consultants' entries on every project it invoices", async () => {
  const response = await requestAs(
    member,
    "/invoice-data/subcontracts/bergen/oslo/csv?month=2026-10",
  );
  expect(response.headers.get("Content-Disposition")).toContain('filename="bergen-oslo.csv"');
  const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.bytes());
  expect(csv).toBe(
    [
      "\uFEFFProjectCode;ProjectName;SpentDate;User;Task;Hours;Amount",
      "OL-1;Portal;06.10.2026;Per;Build;1;0",
      "OL-2;Fixed;06.10.2026;Per;Build;1;0",
    ].join("\n"),
  );
});

test("a subcontractor's projects download as one PDF", async () => {
  const response = await requestAs(
    member,
    "/invoice-data/subcontracts/bergen/oslo/pdf?month=2026-10",
  );
  expect(response.headers.get("Content-Disposition")).toContain('filename="bergen-oslo.pdf"');
  expect(isPdf(await response.bytes())).toBe(true);
});

test("an organization with no hours on another's projects has nothing to invoice it", async () => {
  // Stockholm logged nothing on Oslo's projects, and Oslo can't subcontract to itself.
  for (const pair of ["stockholm/oslo", "oslo/oslo"]) {
    const response = await requestAs(
      member,
      `/invoice-data/subcontracts/${pair}/csv?month=2026-10`,
    );
    expect(response.status).toBe(404);
  }
});

test("a project outside the month's invoice data has no files to download", async () => {
  for (const file of ["pdf", "csv"]) {
    const response = await requestAs(member, `/invoice-data/${internalId}/${file}?month=2026-10`);
    expect(response.status).toBe(404);
  }
});

test("the zip holds the invoice data of every invoice on the page", async () => {
  const response = await requestAs(member, "/invoice-data/zip?month=2026-10");
  expect(response.headers.get("Content-Type")).toBe("application/zip");
  expect(response.headers.get("Content-Disposition")).toContain(
    'filename="10 October - invoice data.zip"',
  );
  const files = unzipSync(await response.bytes());
  // By the organization that sends each invoice, then who sends it.
  expect(Object.keys(files)).toEqual([
    "Variant Bergen AS/Uten ansvarlig/OL-4.pdf",
    "Variant Bergen AS/Uten ansvarlig/OL-4.csv",
    "Variant Oslo AS/Uten ansvarlig/OL-2.pdf",
    "Variant Oslo AS/Uten ansvarlig/OL-2.csv",
    "Variant Oslo AS/Ola/OL-1.pdf",
    "Variant Oslo AS/Ola/OL-1.csv",
    "Variant Stockholm AB/Uten ansvarlig/OL-5.pdf",
    "Variant Stockholm AB/Uten ansvarlig/OL-5.csv",
    "Variant Bergen AS/Internfakturering/bergen-oslo.pdf",
    "Variant Bergen AS/Internfakturering/bergen-oslo.csv",
    "Variant Oslo AS/Internfakturering/oslo-stockholm.pdf",
    "Variant Oslo AS/Internfakturering/oslo-stockholm.csv",
  ]);
  const pdfs = Object.entries(files).filter(([name]) => name.endsWith(".pdf"));
  expect(pdfs.every(([, bytes]) => isPdf(bytes))).toBe(true);
});

test("a subcontractor's invoice has a line per consultant and project, adding up to its total", () => {
  const line = {
    client: "Ærlig Øl",
    projectCode: "OL-1",
    projectName: "Portal",
    consultant: "Per",
    billableHours: 7.5,
    rate: 1500,
    amount: 11250,
    currency: "NOK",
  };
  const data = toSubcontractorInvoiceData(
    "Variant Oslo AS",
    Temporal.PlainYearMonth.from("2026-10"),
    [
      line,
      {
        ...line,
        client: "Annen Kunde AS",
        projectCode: "OL-2",
        projectName: "Appen",
        amount: 3000,
        billableHours: 2,
      },
      // A fixed-price project's hours have no rate or amount.
      {
        ...line,
        projectCode: "OL-3",
        projectName: "Fixed",
        billableHours: 1,
        rate: null,
        amount: 0,
      },
    ],
  );
  expect(data.client).toBe("Variant Oslo AS");
  // The amounts leave the currency out, so the PDF names it in their labels.
  expect(data.currency).toBe("NOK");
  expect(
    data.lines.map(({ client, project, rate, amount }) => [client, project, rate, amount]),
  ).toEqual([
    ["Ærlig Øl", "Portal (OL-1)", "1\u00a0500,00", "11\u00a0250,00"],
    ["Annen Kunde AS", "Appen (OL-2)", "1\u00a0500,00", "3\u00a0000,00"],
    ["Ærlig Øl", "Fixed (OL-3)", "", ""],
  ]);
  expect(data.amount).toBe("14\u00a0250,00");
  expect(data.hours).toBe("10,5\u00a0h");
});
