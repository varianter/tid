import { formatMonth } from "@tid/calendar/dateDisplay";
import { formatTotalHours } from "@tid/elements/hours";
import { Button, ColorMode, DataGrid, EmptyState, Page, PeriodNavigation } from "@tid/ui";
import type { Context } from "hono";
import { formatAmounts, sumAmounts } from "../domain/amount/amount";
import type { UserEnv } from "../domain/users/user";
import { yearsAround } from "../framework/periodNavigation";
import { type QueryProps, queryPage } from "../framework/queryPage";
import {
  type ClientInvoice,
  type InvoicedProject,
  loadInvoices,
  type SubcontractorInvoice,
} from "../invoiceData/invoice.data";
import {
  invoiceDataCsvUrl,
  invoiceDataPdfUrl,
  invoiceDataZipUrl,
  subcontractorInvoiceDataCsvUrl,
  subcontractorInvoiceDataPdfUrl,
} from "../invoiceData/invoiceData.url";
import { sumBillableHours } from "../invoiceData/invoicedHours";
import { billingLabels } from "../projects/billing";
import { invoiceDataUrl } from "./monthClose.url";
import { MonthCloseTabs } from "./monthCloseTabs";
import { countLockedOrganizations } from "./monthLock.data";

export const invoiceDataList = queryPage({
  url: invoiceDataUrl,
  loader: async (c: Context<UserEnv>, { month }) => ({
    invoices: await loadInvoices(month),
    locks: await countLockedOrganizations(month),
    ownOrganization: c.get("user").organization.slug,
  }),
  view: InvoiceDataListPage,
});

function InvoiceDataListPage({
  invoices: { clientInvoices, subcontractorInvoices },
  locks,
  ownOrganization,
  query,
  href,
}: {
  invoices: { clientInvoices: ClientInvoice[]; subcontractorInvoices: SubcontractorInvoice[] };
  locks: { organizations: number; locked: number };
  ownOrganization: string;
} & QueryProps<typeof invoiceDataUrl>) {
  const { month } = query;
  const unlocked = locks.organizations - locks.locked;
  const invoicingOrganizations = [
    ...new Set([...clientInvoices, ...subcontractorInvoices].map((invoice) => invoice.invoicedBy)),
  ].sort((left, right) => left.localeCompare(right, "nb"));
  return (
    <Page
      title="Month close"
      description="Hours on billable projects, to support invoicing"
      period={
        <PeriodNavigation
          previousHref={href({ month: month.subtract({ months: 1 }) })}
          nextHref={href({ month: month.add({ months: 1 }) })}
          previousLabel="Previous month"
          nextLabel="Next month"
          years={yearsAround(month, href)}
        >
          {formatMonth(month)}
        </PeriodNavigation>
      }
    >
      <MonthCloseTabs active="invoiceData" month={month} organization={ownOrganization} />
      {invoicingOrganizations.length === 0 ? (
        <EmptyState title="Nothing to invoice">
          No billable hours were logged in {formatMonth(month)}.
        </EmptyState>
      ) : (
        <div class="stack-v flex-nowrap gap-m">
          {unlocked > 0 && (
            <ColorMode
              palette="yellow"
              class="d-block b-all bc-default br-l py-xs px-m ink-default surface-tinted"
            >
              {unlocked} of {locks.organizations} organizations haven't locked {formatMonth(month)},
              so these numbers may still change.
            </ColorMode>
          )}
          <div>
            <Button as="a" href={invoiceDataZipUrl.path(query)} data-variant="outlined">
              Download all
            </Button>
          </div>
          <DataGrid
            columns={[
              { label: "Client" },
              { label: "Project" },
              { label: "Invoicing lead" },
              { label: "Billable hours", kind: "number" },
              { label: "Amount", kind: "number" },
              { label: "Download", kind: "action" },
            ]}
          >
            {invoicingOrganizations.map((organization) => (
              <InvoicingOrganizationRows
                organization={organization}
                clientInvoices={clientInvoices.filter(
                  (invoice) => invoice.invoicedBy === organization,
                )}
                subcontractorInvoices={subcontractorInvoices.filter(
                  (invoice) => invoice.invoicedBy === organization,
                )}
                month={month}
              />
            ))}
          </DataGrid>
        </div>
      )}
    </Page>
  );
}

/**
 * What an organization invoices: its clients for the projects it owns the contract for, then other
 * contract owners for its consultants' hours on their projects, with the total.
 */
function InvoicingOrganizationRows({
  organization,
  clientInvoices,
  subcontractorInvoices,
  month,
}: {
  organization: string;
  clientInvoices: ClientInvoice[];
  subcontractorInvoices: SubcontractorInvoice[];
  month: Temporal.PlainYearMonth;
}) {
  const projects = [
    ...clientInvoices,
    ...subcontractorInvoices.flatMap((invoice) => invoice.projects),
  ];
  // Only hourly projects have an amount; fixed-price ones are invoiced by their contract.
  const amounts = sumAmounts(projects);
  const [someCurrency] = Object.keys(amounts);
  const hours = sumBillableHours(projects);
  return (
    <>
      <DataGrid.Group>
        <h2 class="fs-xs fw-bold">{organization}</h2>
      </DataGrid.Group>
      {clientInvoices.map((invoice) => (
        <DataGrid.Row>
          {invoice.client}
          <DataGrid.Title secondary={invoice.code}>
            <a href={`/projects/${invoice.id}`}>{invoice.name}</a>
          </DataGrid.Title>
          {invoice.invoicingLead ?? ""}
          {formatTotalHours(invoice.billableHours * 60)}
          <InvoicedAmount projects={[invoice]} />
          <Downloads
            pdfHref={invoiceDataPdfUrl.path({ projectId: invoice.id, month })}
            csvHref={invoiceDataCsvUrl.path({ projectId: invoice.id, month })}
          />
        </DataGrid.Row>
      ))}
      {subcontractorInvoices.map((invoice) => {
        const pair = {
          subcontractor: invoice.subcontractor.slug,
          contractOwner: invoice.contractOwner.slug,
          month,
        };
        return (
          <DataGrid.Row tint="blue">
            {invoice.contractOwner.legalName}
            <span class="stack-v flex-nowrap gap-xs">
              {invoice.projects.map((project) => (
                <DataGrid.Title secondary={`${project.code} · ${project.client}`}>
                  <a href={`/projects/${project.id}`}>{project.name}</a>
                </DataGrid.Title>
              ))}
            </span>
            {""}
            {formatTotalHours(sumBillableHours(invoice.projects) * 60)}
            <InvoicedAmount projects={invoice.projects} />
            <Downloads
              pdfHref={subcontractorInvoiceDataPdfUrl.path(pair)}
              csvHref={subcontractorInvoiceDataCsvUrl.path(pair)}
            />
          </DataGrid.Row>
        );
      })}
      <DataGrid.Footer class="mb-m">
        Total
        {""}
        {""}
        <data value={hours}>{formatTotalHours(hours * 60)}</data>
        {someCurrency ? (
          <span class="fw-bold">{formatAmounts(amounts, someCurrency)}</span>
        ) : (
          <span class="ink-subtle">–</span>
        )}
        {""}
      </DataGrid.Footer>
    </>
  );
}

/** The hourly projects' amount, or how the projects are billed when none is hourly. */
function InvoicedAmount({ projects }: { projects: InvoicedProject[] }) {
  const hourly = projects.filter((project) => project.billing === "hourly" && project.currency);
  const currency = hourly[0]?.currency;
  if (!currency) return <>{projects[0] ? billingLabels[projects[0].billing] : ""}</>;
  return <>{formatAmounts(sumAmounts(hourly), currency)}</>;
}

function Downloads({ pdfHref, csvHref }: { pdfHref: string; csvHref: string }) {
  return (
    <span class="stack-h flex-nowrap gap-xs">
      <Button as="a" href={pdfHref} data-variant="outlined" data-size="small">
        PDF
      </Button>
      <Button as="a" href={csvHref} data-variant="outlined" data-size="small">
        CSV
      </Button>
    </span>
  );
}
