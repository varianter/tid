import { projects, timeEntriesExport } from "@tid/db/schema";
import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { database } from "../framework/database";
import { inMonth } from "../framework/monthCondition";
import type { InvoiceDataEntry } from "./invoiceDataCsv";

/**
 * A project's code, and each of its entries in `month` by everyone, newest first. Undefined for no
 * such project.
 */
export async function loadInvoiceDataCsv(
  projectId: number,
  month: Temporal.PlainYearMonth,
): Promise<{ projectCode: string; entries: InvoiceDataEntry[] } | undefined> {
  const [project] = await database
    .select({ code: projects.code })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (!project) return undefined;

  const entries = await selectEntries(eq(timeEntriesExport.projectCode, project.code), month);
  return { projectCode: project.code, entries };
}

/** The entries in `month` on the projects by the consultants of the organization `legalName`. */
export const loadSubcontractedEntries = (
  projectCodes: string[],
  legalName: string,
  month: Temporal.PlainYearMonth,
) =>
  selectEntries(
    and(
      inArray(timeEntriesExport.projectCode, projectCodes),
      // The view names the consultant's organization by its legal name.
      eq(timeEntriesExport.accountName, legalName),
    ),
    month,
  );

/** By project, then newest first. */
function selectEntries(where: SQL | undefined, month: Temporal.PlainYearMonth) {
  const view = timeEntriesExport;
  return database
    .select({
      projectCode: view.projectCode,
      projectName: view.projectName,
      spentOn: view.spentDate,
      user: view.userName,
      task: view.taskName,
      // The view rounds hours to two decimals, which minutes undo exactly.
      minutes: sql`round(${view.hours} * 60)`.mapWith(Number),
      amount: sql`coalesce(${view.amount}, 0)`.mapWith(Number),
    })
    .from(view)
    .where(and(where, inMonth(view.spentDate, month)))
    .orderBy(view.projectCode, desc(view.spentDate), view.userName, view.taskName);
}
