import {
  organizations,
  projectOrganizations,
  projects,
  timeEntriesExport,
  users,
} from "@tid/db/schema";
import { and, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { database } from "../framework/database";
import type { Billing } from "../projects/billing";
import type { SubcontractedHours } from "./invoiceData";
import { invoicedHoursIn } from "./invoicedHours";

/** A project's billable hours in a month, and their amount at the client's price. */
export type InvoicedProject = {
  id: number;
  code: string;
  name: string;
  client: string;
  billing: Billing;
  billableHours: number;
  amount: number;
  currency: string | null;
};

/** The contract owner invoices the client for everyone's hours on a project. */
export type ClientInvoice = InvoicedProject & {
  /** The contract owner's name. */
  invoicedBy: string;
  /** The contract owner's legal name. */
  invoicedByLegalName: string;
  invoicingLead: string | null;
};

/**
 * An organization invoices a contract owner for its own consultants' hours on every project of
 * the contract owner's they worked on.
 */
export type SubcontractorInvoice = {
  /** The subcontractor's name. */
  invoicedBy: string;
  subcontractor: InvoicingOrganization;
  contractOwner: InvoicingOrganization;
  projects: InvoicedProject[];
};

type InvoicingOrganization = Pick<
  typeof organizations.$inferSelect,
  "slug" | "legalName" | "country"
>;

/**
 * Every invoice's data in `month`. Client invoices by contract owner, client and project;
 * subcontractor invoices by subcontractor and contract owner, each with its projects by client.
 */
export async function loadInvoices(month: Temporal.PlainYearMonth) {
  const where = invoicedHoursIn(month);
  const [clientInvoices, subcontractorInvoices] = await Promise.all([
    selectClientInvoices(where),
    selectSubcontractorInvoices(where),
  ]);
  return { clientInvoices, subcontractorInvoices };
}

/**
 * The project's client invoice in `month`: undefined when there's none, so its files aren't made
 * for a month it isn't invoiced in.
 */
export async function loadClientInvoice(
  projectId: number,
  month: Temporal.PlainYearMonth,
): Promise<ClientInvoice | undefined> {
  const [invoice] = await selectClientInvoices(
    and(eq(projects.id, projectId), invoicedHoursIn(month)),
  );
  return invoice;
}

/** What `subcontractor` invoices `contractOwnerSlug` in `month`: undefined for nothing. */
export async function loadSubcontractorInvoice(
  subcontractor: string,
  contractOwnerSlug: string,
  month: Temporal.PlainYearMonth,
): Promise<SubcontractorInvoice | undefined> {
  const [invoice] = await selectSubcontractorInvoices(
    and(
      eq(organizations.slug, subcontractor),
      eq(contractOwner.slug, contractOwnerSlug),
      invoicedHoursIn(month),
    ),
  );
  return invoice;
}

/**
 * Each consultant's billable hours on each project of the invoice in `month`, by client, project
 * and consultant. A rate is fixed for a month, so each has one.
 */
export function loadSubcontractedHours(
  { subcontractor, projects: invoiced }: SubcontractorInvoice,
  month: Temporal.PlainYearMonth,
): Promise<SubcontractedHours[]> {
  const view = timeEntriesExport;
  return database
    .select({
      client: view.clientName,
      projectCode: view.projectCode,
      projectName: view.projectName,
      consultant: view.userName,
      billableHours: sql`sum(${view.billableHours})`.mapWith(Number),
      rate: sql<number | null>`${view.billableRate}`.mapWith((rate) =>
        rate === null ? null : Number(rate),
      ),
      amount: sql`coalesce(sum(${view.amount}), 0)`.mapWith(Number),
      currency: projects.currency,
    })
    .from(view)
    .innerJoin(projects, eq(projects.code, view.projectCode))
    .where(
      and(
        inArray(
          view.projectCode,
          invoiced.map((project) => project.code),
        ),
        // The view names the consultant's organization by its legal name.
        eq(view.accountName, subcontractor.legalName),
        invoicedHoursIn(month),
      ),
    )
    .groupBy(
      view.clientName,
      view.projectCode,
      view.projectName,
      view.userName,
      view.billableRate,
      projects.currency,
    )
    .orderBy(view.clientName, view.projectName, view.userName);
}

const invoicedProjectColumns = {
  id: projects.id,
  code: projects.code,
  name: projects.name,
  client: timeEntriesExport.clientName,
  billing: projects.billing,
  billableHours: sql`sum(${timeEntriesExport.billableHours})`.mapWith(Number),
  amount: sql`coalesce(sum(${timeEntriesExport.amount}), 0)`.mapWith(Number),
  currency: projects.currency,
};

function selectClientInvoices(where: SQL | undefined): Promise<ClientInvoice[]> {
  const view = timeEntriesExport;
  return database
    .select({
      ...invoicedProjectColumns,
      invoicedBy: organizations.name,
      invoicedByLegalName: organizations.legalName,
      invoicingLead: users.name,
    })
    .from(view)
    .innerJoin(projects, eq(projects.code, view.projectCode))
    .innerJoin(projectOrganizations, contractOwnerOf(projects.id))
    .innerJoin(organizations, eq(organizations.id, projectOrganizations.orgId))
    .leftJoin(users, eq(users.id, projects.invoicingLeadId))
    .where(where)
    .groupBy(projects.id, view.clientName, organizations.id, users.name)
    .orderBy(organizations.name, view.clientName, projects.name);
}

const contractOwner = alias(organizations, "contract_owner");

/** `organizations` is the subcontractor here: the organization of the consultants who logged. */
async function selectSubcontractorInvoices(
  where: SQL | undefined,
): Promise<SubcontractorInvoice[]> {
  const view = timeEntriesExport;
  const rows = await database
    .select({
      project: invoicedProjectColumns,
      invoicedBy: organizations.name,
      subcontractor: {
        slug: organizations.slug,
        legalName: organizations.legalName,
        country: organizations.country,
      },
      contractOwner: {
        slug: contractOwner.slug,
        legalName: contractOwner.legalName,
        country: contractOwner.country,
      },
    })
    .from(view)
    .innerJoin(projects, eq(projects.code, view.projectCode))
    .innerJoin(projectOrganizations, contractOwnerOf(projects.id))
    .innerJoin(contractOwner, eq(contractOwner.id, projectOrganizations.orgId))
    // The view names the consultant's organization by its legal name.
    .innerJoin(organizations, eq(organizations.legalName, view.accountName))
    .where(and(where, ne(organizations.id, contractOwner.id)))
    .groupBy(projects.id, view.clientName, organizations.id, contractOwner.id)
    .orderBy(organizations.name, contractOwner.legalName, view.clientName, projects.name);
  const byPair = Map.groupBy(rows, (row) => `${row.subcontractor.slug} ${row.contractOwner.slug}`);
  return [...byPair.values()].flatMap((pair) => {
    const [first] = pair;
    if (!first) return [];
    return [
      {
        invoicedBy: first.invoicedBy,
        subcontractor: first.subcontractor,
        contractOwner: first.contractOwner,
        projects: pair.map((row) => row.project),
      },
    ];
  });
}

const contractOwnerOf = (projectId: typeof projects.id) =>
  and(
    eq(projectOrganizations.projectId, projectId),
    eq(projectOrganizations.isContractOwner, true),
  );
