import { firstDayOf } from "@tid/calendar/calendarMonth";
import { formatMonth } from "@tid/calendar/dateDisplay";
import { projects, timeEntriesExport, users } from "@tid/db/schema";
import { formatTotalHours } from "@tid/elements/hours";
import {
  DataGrid,
  type DataGridColumn,
  EmptyState,
  Page,
  PeriodNavigation,
  ProgressBar,
  Stat,
  StatList,
  Tabs,
} from "@tid/ui";
import { attributes } from "@tid/via/attributes";
import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Child } from "hono/jsx";
import {
  findConsultantFilter,
  listConsultantFilters,
} from "../consultantFilters/consultantFilter.data";
import { ConsultantFilterSelect } from "../consultantFilters/consultantFilterSelect";
import {
  deleteConsultantFilterPath,
  editConsultantFilterPath,
  newConsultantFilterPath,
} from "../consultantFilters/consultantFilters.url";
import { consultantPath } from "../consultants/consultants.url";
import { type Amounts, addAmounts, formatAmounts } from "../domain/amount/amount";
import { capacityMinutes } from "../domain/capacity/capacity";
import {
  completeOrganization,
  type OrganizationFilter,
  OrganizationSelect,
  resolveOrganizationFilter,
} from "../domain/organizations/organizationFilter";
import type { User } from "../domain/users/user";
import { database } from "../framework/database";
import { Filtered } from "../framework/filter";
import { inMonth } from "../framework/monthCondition";
import { yearsAround } from "../framework/periodNavigation";
import { type QueryProps, queryPage } from "../framework/queryPage";
import { FixedPriceCheckbox, fixedPriceCondition } from "../projects/fixedPriceFilter";
import { projectReportUrl } from "../projects/projects.url";
import { formatShare } from "../share/share";
import { BillableCheckbox, billableCondition } from "./billableFilter";
import { reportUrl, type Tab, tabs } from "./reports.url";

export const monthlyReport = queryPage({
  url: reportUrl,
  complete: completeOrganization,
  loader: async (c, query) => {
    const { month, tab, billable, fixedPrice, consultants } = query;
    const organizationFilter = await resolveOrganizationFilter(c);
    if (organizationFilter instanceof Response) return organizationFilter;
    const { selected } = organizationFilter;
    const viewer: User = c.get("user");
    const [consultantFilters, consultantFilter] = await Promise.all([
      listConsultantFilters(viewer.id, selected.value),
      consultants === undefined ? undefined : findConsultantFilter(viewer.id, consultants),
    ]);
    // Someone else's filter, a deleted one, or one made for another organization narrows nothing,
    // so it leaves the address rather than show a report it doesn't describe.
    if (consultants !== undefined && consultantFilter?.organization !== selected.value) {
      return c.redirect(reportUrl.path({ ...query, consultants: undefined }));
    }
    const members = consultantFilter?.memberIds;
    const view = timeEntriesExport;
    const inReport = and(
      inArray(
        view.accountName,
        selected.organizations.map((organization) => organization.legalName),
      ),
      inMonth(view.spentDate, month),
      // The export view names people by email, the one column it shares with users.
      members &&
        inArray(
          view.userEmail,
          database.select({ email: users.email }).from(users).where(inArray(users.id, members)),
        ),
      billableCondition(billable, view.billable),
      // Fixed price only narrows billable hours, so a report without filters has every hour.
      billable ? fixedPriceCondition(fixedPrice, projects.billing) : undefined,
    );

    const totals = {
      hours: sql`sum(${view.hours})`.mapWith(Number),
      billableHours: sql`sum(${view.billableHours})`.mapWith(Number),
      // Grouped by currency as well, then merged by mergeCurrencies.
      currency: projects.currency,
      amount: sql`coalesce(sum(${view.amount}), 0)`.mapWith(Number),
    };
    // Shown as the amount when nothing was billed, since there's no currency to show it in.
    const currency = selected.currency;

    const report = await (async (): Promise<ReportRows> => {
      switch (tab) {
        case "overview":
          return {
            tab,
            rows: mergeCurrencies(
              await database
                .select({
                  id: projects.id,
                  code: view.projectCode,
                  name: view.projectName,
                  client: view.clientName,
                  ...totals,
                })
                .from(view)
                .innerJoin(projects, eq(projects.code, view.projectCode))
                .where(inReport)
                .groupBy(
                  projects.id,
                  view.projectCode,
                  view.projectName,
                  view.clientName,
                  projects.currency,
                )
                .orderBy(view.projectName),
            ),
          };
        case "consultants": {
          const rows = mergeCurrencies(
            await database
              .select({
                id: users.id,
                email: view.userEmail,
                name: view.userName,
                lastDay: users.lastDay,
                ...totals,
              })
              .from(view)
              .innerJoin(projects, eq(projects.code, view.projectCode))
              .innerJoin(users, eq(users.email, view.userEmail))
              .where(inReport)
              .groupBy(users.id, view.userEmail, view.userName, projects.currency)
              .orderBy(view.userName),
          );
          return {
            tab,
            rows: rows.map(({ lastDay, ...row }) => ({
              ...row,
              capacityHours:
                capacityMinutes(month, selected.country, selected.fullDayMinutes, lastDay) / 60,
            })),
          };
        }
      }
    })();

    // Every tab groups the same entries, so its rows add up to the whole report.
    const rows: Totals[] = report.rows;
    const sumOf = (field: "hours" | "billableHours") =>
      rows.reduce((total, row) => total + row[field], 0);
    const total: Totals = {
      hours: sumOf("hours"),
      billableHours: sumOf("billableHours"),
      amounts: rows.reduce<Amounts>((total, row) => addAmounts(total, row.amounts), {}),
    };
    // Everyone employed in the month, including those who logged nothing.
    const employed = await database
      .select({ lastDay: users.lastDay })
      .from(users)
      .where(
        and(
          inArray(
            users.orgId,
            selected.organizations.map((organization) => organization.id),
          ),
          or(isNull(users.lastDay), gte(users.lastDay, firstDayOf(month))),
          members && inArray(users.id, members),
        ),
      );
    const capacityHours =
      employed.reduce(
        (sum, { lastDay }) =>
          sum + capacityMinutes(month, selected.country, selected.fullDayMinutes, lastDay),
        0,
      ) / 60;
    return {
      organizationFilter,
      consultantFilters,
      consultantFilter,
      report,
      total,
      capacityHours,
      currency,
    };
  },
  view: ReportPage,
});

type Totals = { hours: number; billableHours: number; amounts: Amounts };

// Non-billable projects have no currency, but no amount either.
type CurrencyTotals = Omit<Totals, "amounts"> & { currency: string | null; amount: number };

type Merged<Row> = Omit<Row, "currency" | "amount"> & Totals;

/**
 * Merges rows that differ only by currency. The queries group by currency so amounts in different
 * currencies aren't added, and order by their other columns so those rows are adjacent.
 */
export function mergeCurrencies<Row extends CurrencyTotals>(rows: Row[]): Merged<Row>[] {
  const merged: Merged<Row>[] = [];
  let previousKey: string | undefined;
  for (const { currency, amount, hours, billableHours, ...dimension } of rows) {
    const key = JSON.stringify(dimension);
    const amounts = amount === 0 || currency === null ? {} : { [currency]: amount };
    const last = merged.at(-1);
    if (last && key === previousKey) {
      last.hours += hours;
      last.billableHours += billableHours;
      last.amounts = addAmounts(last.amounts, amounts);
    } else {
      merged.push({ ...dimension, hours, billableHours, amounts } as Merged<Row>);
    }
    previousKey = key;
  }
  return merged;
}

/** One tab's rows, each grouping the report's entries by that tab's dimension. */
export type ReportRows =
  | {
      tab: "overview";
      rows: (Totals & { id: number; code: string; name: string; client: string })[];
    }
  | {
      tab: "consultants";
      rows: (Totals & { id: number; email: string; name: string; capacityHours: number })[];
    };

type ReportTable = {
  columns: DataGridColumn[];
  rows: { cells: Child[]; href?: string }[];
  footer: Child[];
};

const tabLabels: Record<Tab, string> = {
  overview: "Overview",
  consultants: "Consultants",
};

function ReportPage({
  organizationFilter,
  consultantFilters,
  consultantFilter,
  report,
  total,
  capacityHours,
  currency,
  query,
  href,
}: {
  organizationFilter: OrganizationFilter;
  /** The viewer's saved filters for the organization, to pick from. */
  consultantFilters: { id: number; name: string }[];
  /** The one the report is narrowed to, if any. */
  consultantFilter: { id: number; name: string } | undefined;
  report: ReportRows;
  total: Totals;
  capacityHours: number;
  currency: string;
} & QueryProps<typeof reportUrl>) {
  const { month } = query;
  const projectHref = (projectId: number) =>
    projectReportUrl.path({
      projectId,
      month,
      organization: organizationFilter.selected.value,
      tab: "consultants",
    });
  const consultantHref = (userId: number) => consultantPath(userId, month);
  const table = reportTable(report, total, currency, projectHref, consultantHref);
  return (
    <Page
      title="Reports"
      actions={[
        {
          label: "New filter",
          href: newConsultantFilterPath(organizationFilter.selected.value, href({})),
          [attributes.layer]: true,
        },
        consultantFilter !== undefined && {
          label: "Edit filter",
          href: editConsultantFilterPath(consultantFilter.id, href({})),
          [attributes.layer]: true,
        },
        consultantFilter !== undefined && {
          label: "Delete filter",
          href: deleteConsultantFilterPath(consultantFilter.id, href({ consultants: undefined })),
          [attributes.layer]: true,
        },
      ]}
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
      <Filtered
        by={
          <>
            <OrganizationSelect {...organizationFilter} />
            {(consultantFilters.length > 0 || consultantFilter) && (
              <ConsultantFilterSelect filters={consultantFilters} selected={consultantFilter?.id} />
            )}
            <BillableCheckbox />
            {query.billable && <FixedPriceCheckbox />}
          </>
        }
      >
        <Summary {...total} capacityHours={capacityHours} currency={currency} />
        <section>
          <Tabs aria-label="Group by">
            {tabs.map((tabName) => (
              <Tabs.Link href={href({ tab: tabName })} active={tabName === report.tab}>
                {tabLabels[tabName]}
              </Tabs.Link>
            ))}
          </Tabs>
          <div class="b-all bc-subtle br-l p-m mt-s">
            {table.rows.length === 0 ? (
              <EmptyState title="No hours logged">
                No time was logged in {formatMonth(month)}
                {consultantFilter && ` by the consultants in ${consultantFilter.name}`}.
              </EmptyState>
            ) : (
              <DataGrid columns={table.columns}>
                {table.rows.map((row) => (
                  <DataGrid.Row href={row.href}>{row.cells}</DataGrid.Row>
                ))}
                <DataGrid.Footer>{table.footer}</DataGrid.Footer>
              </DataGrid>
            )}
          </div>
        </section>
      </Filtered>
    </Page>
  );
}

function reportTable(
  report: ReportRows,
  total: Totals,
  currency: string,
  projectHref: (projectId: number) => string,
  consultantHref: (userId: number) => string,
): ReportTable {
  switch (report.tab) {
    case "overview":
      return {
        columns: [
          { label: "Name" },
          { label: "Client" },
          // A project is billable or not as a whole, so one column holds all its hours.
          { label: "Hours", kind: "number" },
          { label: "Billable amount", kind: "number" },
        ],
        rows: report.rows.map((row) => ({
          cells: [
            <DataGrid.Title secondary={row.code}>{row.name}</DataGrid.Title>,
            row.client,
            formatTotalHours(row.hours * 60),
            formatAmounts(row.amounts, currency),
          ],
          href: projectHref(row.id),
        })),
        footer: [
          "Total",
          "",
          formatTotalHours(total.hours * 60),
          formatAmounts(total.amounts, currency),
        ],
      };
    case "consultants":
      return {
        columns: [
          { label: "Name" },
          { label: "Hours", kind: "number" },
          { label: "Utilization", kind: "number" },
          // Overtime explains the bar next to it, so it needs no header of its own.
          { kind: "fit" },
          { label: "Billable hours", kind: "number" },
          { label: "Billable amount", kind: "number" },
        ],
        rows: report.rows.map((row) => ({
          cells: [
            <DataGrid.Title>{row.name}</DataGrid.Title>,
            formatTotalHours(row.hours * 60),
            <Utilization
              hours={row.hours}
              billableHours={row.billableHours}
              capacityHours={row.capacityHours}
            />,
            <Overtime hours={row.hours} capacityHours={row.capacityHours} />,
            <BillableHours hours={row.hours} billableHours={row.billableHours} />,
            formatAmounts(row.amounts, currency),
          ],
          href: consultantHref(row.id),
        })),
        // Utilization has no total, since consultants who started or left mid-month skew any sum.
        footer: [
          "Total",
          formatTotalHours(total.hours * 60),
          "",
          "",
          <BillableHours hours={total.hours} billableHours={total.billableHours} />,
          formatAmounts(total.amounts, currency),
        ],
      };
  }
}

function Summary({
  hours,
  billableHours,
  amounts,
  capacityHours,
  currency,
}: Totals & { capacityHours: number; currency: string }) {
  return (
    <StatList>
      <Stat
        label="Logged"
        value={formatTotalHours(hours * 60)}
        share={formatShare(hours, capacityHours)}
        outOf={`${formatTotalHours(capacityHours * 60)}`}
      >
        <ProgressBar max={capacityHours} segments={[{ value: hours, palette: "purple" }]} />
      </Stat>
      <Stat
        label="Billable"
        value={formatTotalHours(billableHours * 60)}
        share={formatShare(billableHours, hours)}
        note={`${formatTotalHours((hours - billableHours) * 60)} non-billable`}
      >
        <ProgressBar
          max={hours}
          segments={[
            { value: billableHours, palette: "blue" },
            { value: hours - billableHours, palette: "blue", shade: "soft" },
          ]}
        />
      </Stat>
      <Stat label="Billable amount" value={formatAmounts(amounts, currency)} />
    </StatList>
  );
}

// In em so the bars scale with the table text.
const barWidth = "width: 6em;";

function BillableHours({ hours, billableHours }: { hours: number; billableHours: number }) {
  return (
    <span class="stack-h flex-nowrap items-center justify-end gap-xs">
      {formatTotalHours(billableHours * 60)}
      <span class="ink-subtle fw-regular">{formatShare(billableHours, hours)}</span>
    </span>
  );
}

/** Hours against capacity, with the billable share filling the bar first. */
function Utilization({
  hours,
  billableHours,
  capacityHours,
}: {
  hours: number;
  billableHours: number;
  capacityHours: number;
}) {
  return (
    <span class="stack-h flex-nowrap items-center justify-end gap-xs">
      {formatShare(hours, capacityHours)}
      <span style={barWidth}>
        <ProgressBar
          max={capacityHours}
          segments={[
            { value: billableHours, palette: "blue" },
            { value: hours - billableHours, palette: "blue", shade: "soft" },
          ]}
        />
      </span>
    </span>
  );
}

function Overtime({ hours, capacityHours }: { hours: number; capacityHours: number }) {
  if (hours <= capacityHours) return null;
  return (
    <span class="ink-subtle fw-regular">+{formatTotalHours((hours - capacityHours) * 60)}</span>
  );
}
