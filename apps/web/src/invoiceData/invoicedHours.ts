import { type organizations, timeEntriesExport } from "@tid/db/schema";
import { and, eq } from "drizzle-orm";
import { inMonth } from "../framework/monthCondition";
import { billableCondition } from "../reports/billableFilter";

/**
 * The billable hours in `month`, fixed-price projects' too: what to invoice them for is decided
 * outside the app. The same as the report filtered to billable hours with fixed price, so the two
 * add up.
 */
export const invoicedHoursIn = (month: Temporal.PlainYearMonth) =>
  and(
    inMonth(timeEntriesExport.spentDate, month),
    billableCondition(true, timeEntriesExport.billable),
  );

/**
 * The hours logged by the consultants of the organization with `legalName`, a value or a column to
 * join on: the view names the consultant's organization by its legal name.
 */
export const loggedBy = (legalName: string | typeof organizations.legalName) =>
  eq(timeEntriesExport.accountName, legalName);

export const sumBillableHours = (rows: { billableHours: number }[]) =>
  rows.reduce((sum, row) => sum + row.billableHours, 0);
