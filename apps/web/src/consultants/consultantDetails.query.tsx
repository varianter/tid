import { formatDate, formatMonth } from "@tid/calendar/dateDisplay";
import { todayInOslo } from "@tid/calendar/osloClock";
import { clients, organizations, projects, tasks, timeEntries, users } from "@tid/db/schema";
import { formatTotalHours } from "@tid/elements/hours";
import {
  Badge,
  DataGrid,
  Page,
  PeriodNavigation,
  ProgressBar,
  Section,
  SidebarLayout,
  Stat,
  StatList,
} from "@tid/ui";
import { attributes } from "@tid/via/attributes";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { capacityMinutes, fixedMinutesIn } from "../domain/capacity/capacity";
import { loadFixedMonthlyHours } from "../domain/capacity/fixedMonthlyHours.data";
import { managesOrganization } from "../domain/managers/manager";
import type { UserEnv } from "../domain/users/user";
import { expectedHoursPath } from "../expectedHours/expectedHours.url";
import { database } from "../framework/database";
import { inMonth } from "../framework/monthCondition";
import { yearsAround } from "../framework/periodNavigation";
import { type QueryProps, queryPage } from "../framework/queryPage";
import { type Billing, billingLabels } from "../projects/billing";
import { projectReportUrl } from "../projects/projects.url";
import { formatShare } from "../share/share";
import { MonthEntries, type MonthEntry } from "../timeEntries/monthEntries";
import { consultantsPath, consultantUrl } from "./consultants.url";
import { loadCurrentBillableProjects } from "./currentBillableProjects.data";

export const consultantDetails = queryPage({
  url: consultantUrl,
  loader: async (c: Context<UserEnv>, { userId, month }) => {
    const viewer = c.get("user");
    if (viewer.id !== userId && !viewer.isManager) {
      throw new HTTPException(403, { message: "Only managers can see other users" });
    }
    const [user] = await database
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        firstDay: users.firstDay,
        lastDay: users.lastDay,
        orgId: users.orgId,
        organizationSlug: organizations.slug,
        country: organizations.country,
        fullDayMinutes: organizations.fullDayMinutes,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(eq(users.id, userId));
    if (!user) return c.notFound();

    const fixedHours = (await loadFixedMonthlyHours([user.id])).get(user.id) ?? [];
    const currentBillableProjects =
      (await loadCurrentBillableProjects([user.id], todayInOslo())).get(user.id) ?? [];

    const entriesInMonth = and(
      eq(timeEntries.userId, user.id),
      inMonth(timeEntries.spentOn, month),
    );
    const [monthTotals] = await database
      .select({
        minutes: sql`coalesce(sum(${timeEntries.minutes}), 0)`.mapWith(Number),
        billableMinutes: sql`coalesce(sum(${timeEntries.minutes}) filter (
          where ${projects.billing} <> 'non_billable'
        ), 0)`.mapWith(Number),
      })
      .from(timeEntries)
      .innerJoin(tasks, eq(tasks.id, timeEntries.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(entriesInMonth);

    const entries = await database
      .select({
        spentOn: timeEntries.spentOn,
        minutes: timeEntries.minutes,
        notes: timeEntries.notes,
        task: tasks.name,
        title: projects.name,
        subtitle: clients.name,
      })
      .from(timeEntries)
      .innerJoin(tasks, eq(tasks.id, timeEntries.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .innerJoin(clients, eq(clients.id, projects.clientId))
      .where(entriesInMonth)
      .orderBy(desc(timeEntries.spentOn), projects.name, tasks.name);

    return {
      user,
      viewerIsManager: viewer.isManager,
      canSetExpectedHours: managesOrganization(viewer, user.orgId),
      currentBillableProjects,
      minutes: monthTotals?.minutes ?? 0,
      billableMinutes: monthTotals?.billableMinutes ?? 0,
      monthCapacityMinutes: capacityMinutes(
        month,
        user.country,
        user.fullDayMinutes,
        user.lastDay,
        fixedHours,
      ),
      hasFixedHours: fixedMinutesIn(fixedHours, month) !== null,
      entries,
    };
  },
  view: ConsultantDetailsPage,
});

function ConsultantDetailsPage({
  user,
  viewerIsManager,
  canSetExpectedHours,
  currentBillableProjects,
  minutes,
  billableMinutes,
  monthCapacityMinutes,
  hasFixedHours,
  entries,
  query: { month },
  href,
}: {
  user: {
    id: number;
    name: string;
    email: string;
    firstDay: Temporal.PlainDate | null;
    lastDay: Temporal.PlainDate | null;
    organizationSlug: string;
  };
  viewerIsManager: boolean;
  canSetExpectedHours: boolean;
  currentBillableProjects: CurrentProject[];
  minutes: number;
  billableMinutes: number;
  monthCapacityMinutes: number;
  hasFixedHours: boolean;
  entries: MonthEntry[];
} & QueryProps<typeof consultantUrl>) {
  return (
    <Page
      title={user.name}
      description={
        <>
          {user.email}
          {user.firstDay && <Badge>First day {formatDate(user.firstDay)}</Badge>}
          {user.lastDay && <Badge>Left Variant {formatDate(user.lastDay)}</Badge>}
        </>
      }
      back={
        viewerIsManager
          ? { href: consultantsPath(user.organizationSlug), label: "Consultants" }
          : undefined
      }
      actions={[
        canSetExpectedHours && {
          label: "Expected hours",
          href: expectedHoursPath(user.id),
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
      <SidebarLayout
        sidebar={
          <div class="stack-v gap-m">
            <MonthHours
              minutes={minutes}
              billableMinutes={billableMinutes}
              capacityMinutes={monthCapacityMinutes}
              hasFixedHours={hasFixedHours}
            />
            <CurrentProjects
              projects={currentBillableProjects}
              projectHref={(projectId) =>
                projectReportUrl.path({
                  projectId,
                  month,
                  organization: user.organizationSlug,
                  tab: "consultants",
                })
              }
            />
          </div>
        }
      >
        <Section title="Entries">
          <MonthEntries month={month} entries={entries} titleLabel="Project" />
        </Section>
      </SidebarLayout>
    </Page>
  );
}

type CurrentProject = { id: number; name: string; client: string; billing: Billing };

function CurrentProjects({
  projects,
  projectHref,
}: {
  projects: CurrentProject[];
  projectHref: (projectId: number) => string;
}) {
  return (
    <Section title="Billable projects">
      {projects.length === 0 ? (
        <p class="ink-subtle">Not assigned to any billable project right now.</p>
      ) : (
        <DataGrid columns={[{ label: "Project" }, { label: "Billing", kind: "fit" }]}>
          {projects.map((project) => (
            <DataGrid.Row href={projectHref(project.id)}>
              <DataGrid.Title secondary={project.client}>{project.name}</DataGrid.Title>
              {billingLabels[project.billing]}
            </DataGrid.Row>
          ))}
        </DataGrid>
      )}
    </Section>
  );
}

function MonthHours({
  minutes,
  billableMinutes,
  capacityMinutes,
  hasFixedHours,
}: {
  minutes: number;
  billableMinutes: number;
  capacityMinutes: number;
  hasFixedHours: boolean;
}) {
  const nonBillableMinutes = minutes - billableMinutes;
  return (
    <StatList orientation="vertical">
      <Stat
        label="Logged"
        value={formatTotalHours(minutes)}
        share={formatShare(minutes, capacityMinutes)}
        outOf={`${formatTotalHours(capacityMinutes)}`}
        note={hasFixedHours ? "Fixed hours a month" : undefined}
      >
        <ProgressBar max={capacityMinutes} segments={[{ value: minutes, palette: "purple" }]} />
      </Stat>
      <Stat
        label="Billable"
        value={formatTotalHours(billableMinutes)}
        share={formatShare(billableMinutes, minutes)}
        note={`${formatTotalHours(nonBillableMinutes)} non-billable`}
      >
        <ProgressBar
          max={minutes}
          segments={[
            { value: billableMinutes, palette: "blue" },
            { value: nonBillableMinutes, palette: "blue", shade: "soft" },
          ]}
        />
      </Stat>
    </StatList>
  );
}
