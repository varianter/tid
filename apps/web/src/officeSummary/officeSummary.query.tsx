import { firstDayOf, lastDayOf } from "@tid/calendar/calendarMonth";
import { formatMonth } from "@tid/calendar/dateDisplay";
import { thisMonthInOslo } from "@tid/calendar/osloClock";
import { organizations, projects, timeEntriesExport, users } from "@tid/db/schema";
import {
  BarChart,
  ColorMode,
  DataGrid,
  EmptyState,
  Page,
  PeriodNavigation,
  ProgressBar,
  Stat,
  StatList,
  Tabs,
} from "@tid/ui";
import { between, eq, sql } from "drizzle-orm";
import { formatAmounts } from "../domain/amount/amount";
import { loadFixedMonthlyHours } from "../domain/capacity/fixedMonthlyHours.data";
import { database } from "../framework/database";
import { yearsAround, yearsNear } from "../framework/periodNavigation";
import { type QueryProps, queryPage } from "../framework/queryPage";
import { formatShare } from "../share/share";
import {
  amountPerConsultant,
  averageRates,
  billablePercentByMonth,
  type LoggedTime,
  type OfficeTotals,
  summarizeOffices,
  totalOfOffices,
} from "./officeSummary";
import { officeSummaryUrl } from "./officeSummary.url";
import {
  isYear,
  monthsOf,
  monthsOfYear,
  type Period,
  shiftPeriod,
  togglePeriod,
} from "./officeSummaryPeriod";

type Office = typeof organizations.$inferSelect;

async function loadLoggedTime(period: Period): Promise<LoggedTime[]> {
  const months = monthsOf(period, thisMonthInOslo());
  const first = months[0];
  const last = months.at(-1);
  if (!first || !last) return [];
  const view = timeEntriesExport;
  const month = sql`to_char(${view.spentDate}, 'YYYY-MM')`.mapWith(Temporal.PlainYearMonth.from);
  return database
    .select({
      office: view.accountName,
      userId: users.id,
      lastDay: users.lastDay,
      month,
      currency: projects.currency,
      hours: sql`sum(${view.hours})`.mapWith(Number),
      billableHours: sql`sum(${view.billableHours})`.mapWith(Number),
      billableBaseHours: sql`sum(${view.billableBaseHours})`.mapWith(Number),
      amount: sql`coalesce(sum(${view.amount}), 0)`.mapWith(Number),
      ratedHours:
        sql`coalesce(sum(${view.billableHours}) filter (where ${view.amount} is not null), 0)`.mapWith(
          Number,
        ),
    })
    .from(view)
    .innerJoin(projects, eq(projects.code, view.projectCode))
    .innerJoin(users, eq(users.email, view.userEmail))
    .where(between(view.spentDate, firstDayOf(first), lastDayOf(last)))
    .groupBy(view.accountName, users.id, users.lastDay, month, projects.currency);
}

export const officeSummary = queryPage({
  url: officeSummaryUrl,
  loader: async (_c, { period }) => {
    const offices = await database
      .select()
      .from(organizations)
      .orderBy(organizations.country, organizations.name);
    const [logged, previouslyLogged] = await Promise.all([
      loadLoggedTime(period),
      loadLoggedTime(shiftPeriod(period, -1)),
    ]);
    const fixedHoursByUser = await loadFixedMonthlyHours([
      ...new Set([...logged, ...previouslyLogged].map(({ userId }) => userId)),
    ]);
    const current = summarizeOffices(offices, logged, fixedHoursByUser);
    const previous = summarizeOffices(offices, previouslyLogged, fixedHoursByUser);
    return {
      billableByMonth: billablePercentByMonth(logged),
      offices: offices.map((office) => ({
        office,
        totals: current.get(office.legalName) as OfficeTotals,
      })),
      total: totalOfOffices([...current.values()]),
      previousTotal: totalOfOffices([...previous.values()]),
    };
  },
  view: OfficeSummaryPage,
});

const formatPeriod = (period: Period) => (isYear(period) ? String(period) : formatMonth(period));

function OfficeSummaryPage({
  billableByMonth,
  offices,
  total,
  previousTotal,
  query,
  href,
}: {
  billableByMonth: Map<string, number>;
  offices: { office: Office; totals: OfficeTotals }[];
  total: ReturnType<typeof totalOfOffices>;
  previousTotal: ReturnType<typeof totalOfOffices>;
} & QueryProps<typeof officeSummaryUrl>) {
  const { period } = query;
  const unit = isYear(period) ? "year" : "month";
  const previous = formatPeriod(shiftPeriod(period, -1));
  const toggled = togglePeriod(period, thisMonthInOslo());
  return (
    <Page
      title="Office summary"
      period={
        <>
          <Tabs aria-label="Period">
            <Tabs.Link
              href={href({ period: isYear(period) ? toggled : period })}
              active={!isYear(period)}
            >
              Month
            </Tabs.Link>
            <Tabs.Link
              href={href({ period: isYear(period) ? period : toggled })}
              active={isYear(period)}
            >
              Year
            </Tabs.Link>
          </Tabs>
          <PeriodNavigation
            previousHref={href({ period: shiftPeriod(period, -1) })}
            nextHref={href({ period: shiftPeriod(period, 1) })}
            previousLabel={`Previous ${unit}`}
            nextLabel={`Next ${unit}`}
            years={
              isYear(period)
                ? yearsNear(period, (change) => href({ period: change.year }))
                : yearsAround(period, (change) => href({ period: change.month }))
            }
          >
            {formatPeriod(period)}
          </PeriodNavigation>
        </>
      }
    >
      <StatList>
        <Stat
          label="Billable"
          value={formatShare(total.billableHours, total.billableBaseHours)}
          note={`${formatShare(previousTotal.billableHours, previousTotal.billableBaseHours) || "Nothing"} in ${previous}`}
        >
          <ProgressBar
            max={total.billableBaseHours}
            segments={[
              { value: total.billableHours, palette: "blue" },
              {
                value: total.billableBaseHours - total.billableHours,
                palette: "blue",
                shade: "soft",
              },
            ]}
          />
        </Stat>
        <Stat
          label="Utilization"
          value={formatShare(total.hours, total.capacityHours)}
          note={`${formatShare(previousTotal.hours, previousTotal.capacityHours) || "Nothing"} in ${previous}`}
        >
          <ProgressBar
            max={total.capacityHours}
            segments={[{ value: total.hours, palette: "purple" }]}
          />
        </Stat>
        <Stat
          label="Consultants"
          value={String(total.consultants)}
          note={`${previousTotal.consultants} in ${previous}`}
        />
      </StatList>
      {isYear(period) && (
        <ColorMode palette="blue" class="d-block b-all bc-subtle br-l p-m">
          <BarChart
            aria-label="Billable per month"
            max={100}
            track
            // Every month of the year, so months to come show as empty columns.
            points={monthsOfYear(period).map((month) => ({
              label: month.toString(),
              value: billableByMonth.get(month.toString()) ?? 0,
            }))}
          />
        </ColorMode>
      )}
      <div class="b-all bc-subtle br-l p-m">
        {total.hours === 0 ? (
          <EmptyState title="No hours logged">
            No time was logged in {formatPeriod(period)}.
          </EmptyState>
        ) : (
          <DataGrid
            columns={[
              { label: "Office" },
              { label: "Billable", kind: "number" },
              { label: "Utilization", kind: "number" },
              { label: "Consultants", kind: "number" },
              { label: "Billable amount", kind: "number" },
              { label: "Average rate", kind: "number" },
              { label: "Per consultant", kind: "number" },
            ]}
          >
            {offices
              .filter(({ totals }) => totals.hours > 0)
              .map(({ office, totals }) => (
                <DataGrid.Row>
                  <DataGrid.Title>{office.name}</DataGrid.Title>
                  {formatShare(totals.billableHours, totals.billableBaseHours)}
                  {formatShare(totals.hours, totals.capacityHours)}
                  {totals.consultants}
                  {formatAmounts(totals.amounts, office.currency)}
                  {formatAmounts(averageRates(totals), office.currency)}
                  {formatAmounts(amountPerConsultant(totals), office.currency)}
                </DataGrid.Row>
              ))}
            <DataGrid.Footer>
              {[
                "Total",
                formatShare(total.billableHours, total.billableBaseHours),
                formatShare(total.hours, total.capacityHours),
                total.consultants,
                "",
                "",
                "",
              ]}
            </DataGrid.Footer>
          </DataGrid>
        )}
      </div>
    </Page>
  );
}
