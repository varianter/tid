// The app is live: never edit or delete a migration, since the live database has already run it.
// Add new ones with drizzle-kit generate.

// Where a rule lives is a choice, not a default. Enforce an invariant in the
// database when every writer must obey it or a violation corrupts data — a
// uniqueness, a range, referential integrity, "at most one active lock". Those
// hold for the app, the Harvest import, and any future writer, so no one code
// path can be trusted to keep them. Keep policy and feedback in the app: rules
// that change often, or that need a message the user can act on. When the two
// overlap, keep the invariant in the database and the message in the app.

import { firstDayOf } from "@tid/calendar/calendarMonth";
import type { Country } from "@tid/calendar/publicHolidays";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  foreignKey,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity();
const reference = () => bigint({ mode: "number" }).notNull();

// Bun's driver reads a date as a Date at midnight UTC, whatever the server's time zone, so the day
// is read back in UTC. A day shifts by one if that ever changes; schema.test.ts checks it doesn't.
const dayAtUtcMidnight = (date: Date) => Temporal.PlainDate.from(date.toISOString().slice(0, 10));

// Days are sent as text: a Date would carry a time, which Postgres reads in its own time zone.
const plainDate = customType<{ data: Temporal.PlainDate; driverData: Date }>({
  dataType: () => "date",
  toDriver: (day) => sql`${day.toString()}::date`,
  fromDriver: dayAtUtcMidnight,
});

// A month is stored as its first day, so it compares with the days in it.
const plainYearMonth = customType<{ data: Temporal.PlainYearMonth; driverData: Date }>({
  dataType: () => "date",
  toDriver: (month) => sql`${firstDayOf(month).toString()}::date`,
  fromDriver: (date) => dayAtUtcMidnight(date).toPlainYearMonth(),
});

export const organizations = pgTable(
  "organizations",
  {
    id: id(),
    slug: text().notNull().unique(),
    // Inside the app everyone works at Variant, so the short name says enough.
    name: text().notNull(),
    // Shown wherever someone outside the app sees it. Harvest accounts are matched on it.
    legalName: text().notNull().unique(),
    // ISO 3166-1 alpha-2. Only countries the app has a holiday calendar for.
    country: char({ length: 2 }).$type<Country>().notNull(),
    currency: char({ length: 3 }).notNull(),
    fullDayMinutes: integer().notNull(),
  },
  (table) => [check("full_day_minutes_range", sql`${table.fullDayMinutes} between 1 and 1440`)],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text().notNull(),
    email: text().notNull(),
    orgId: reference().references(() => organizations.id),
    // Only set for people registered before their first day.
    firstDay: plainDate(),
    lastDay: plainDate(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The reporting database identifies people by email, so it must be unique regardless of case.
    uniqueIndex("users_email_unique").on(sql`lower(${table.email})`),
    index("users_org_id").on(table.orgId),
    // Lets assignments check that the user belongs to the organization they're assigned through.
    unique().on(table.id, table.orgId),
  ],
);

export const userRole = pgEnum("user_role", ["manager"]);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: reference().references(() => users.id),
    role: userRole().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.role] })],
);

export const userIdentities = pgTable(
  "user_identities",
  {
    id: id(),
    userId: reference().references(() => users.id),
    provider: text().notNull(),
    tenantId: text().notNull(),
    subject: text().notNull(),
  },
  (table) => [
    unique().on(table.provider, table.tenantId, table.subject),
    unique().on(table.userId, table.provider, table.tenantId),
  ],
);

// Fixed fee projects are billable, but their time has no hourly amount.
export const billing = pgEnum("billing", ["hourly", "fixed_fee", "non_billable"]);

// Clients and projects are shared across organizations. A client found in several
// Harvest accounts becomes one row; downstream reporting matches on project code.
export const clients = pgTable("clients", {
  id: id(),
  name: text().notNull().unique(),
  // Digits only, so the same company can't be entered twice in different formats.
  organizationNumber: text().unique(),
  // The legal name and registered address are copied from the company register when the number
  // is confirmed, so they don't follow later changes there. Null when it couldn't be reached.
  legalName: text(),
  // One line per part: street, postcode and town, country.
  registeredAddress: text().array(),
});

export const clientAccountManagers = pgTable(
  "client_account_managers",
  {
    clientId: reference().references(() => clients.id),
    userId: reference().references(() => users.id),
  },
  (table) => [
    primaryKey({ columns: [table.clientId, table.userId] }),
    index("client_account_managers_user_id").on(table.userId),
  ],
);

export const projects = pgTable(
  "projects",
  {
    id: id(),
    clientId: reference().references(() => clients.id),
    // Used outside the app, and the reporting database holds at most 16 characters.
    code: text().notNull().unique(),
    name: text().notNull(),
    // Billing and currency are fixed once time is logged on the project; see
    // migrations/0007_project_currency.sql.
    billing: billing().notNull(),
    // ISO 4217. Agreed with the client, so it can differ from the contract owner's. Every rate and
    // amount on the project is in it, whoever logs the time. Non-billable projects bill nothing.
    currency: char({ length: 3 }),
    // Only used by reporting, to leave out time such as vacation from billable base hours.
    countsTowardBillableBase: boolean().notNull().default(true),
    startsOn: plainDate(),
    endsOn: plainDate(),
    // The person who makes sure the client gets invoiced. The contract owner, an organization, is
    // who invoices.
    invoicingLeadId: bigint({ mode: "number" }).references(() => users.id),
  },
  (table) => [
    unique().on(table.clientId, table.name),
    check("code_length", sql`length(${table.code}) <= 16`),
    check(
      "billable_projects_count_toward_base",
      sql`${table.billing} = 'non_billable' or ${table.countsTowardBillableBase}`,
    ),
    check("ends_after_start", sql`${table.endsOn} >= ${table.startsOn}`),
    check(
      "billable_projects_have_currency",
      sql`(${table.billing} = 'non_billable') = (${table.currency} is null)`,
    ),
  ],
);

// An organization takes part in a project while it's the contract owner, has someone
// assigned, or is open to members. The app removes the row once none of these holds.
export const projectOrganizations = pgTable(
  "project_organizations",
  {
    projectId: reference().references(() => projects.id),
    orgId: reference().references(() => organizations.id),
    // The organization that invoices the client. Non-billable projects usually have none.
    isContractOwner: boolean().notNull().default(false),
    // Everyone in the organization may log time without being assigned. Only on non-billable
    // projects; see migrations/0005_open_projects.sql.
    openToMembers: boolean().notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.orgId] }),
    uniqueIndex("project_organizations_one_contract_owner")
      .on(table.projectId)
      .where(sql`${table.isContractOwner}`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    projectId: reference().references(() => projects.id),
    name: text().notNull(),
  },
  (table) => [unique().on(table.projectId, table.name)],
);

// Only users from a participating organization may be assigned to the project: org_id must
// be both the user's organization and one of the project's.
export const projectAssignments = pgTable(
  "project_assignments",
  {
    projectId: reference(),
    userId: reference(),
    orgId: reference(),
    startsOn: plainDate(),
    endsOn: plainDate(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    foreignKey({
      name: "project_assignments_user_in_organization",
      columns: [table.userId, table.orgId],
      foreignColumns: [users.id, users.orgId],
    }),
    foreignKey({
      name: "project_assignments_organization_on_project",
      columns: [table.projectId, table.orgId],
      foreignColumns: [projectOrganizations.projectId, projectOrganizations.orgId],
    }),
    index("project_assignments_user_id").on(table.userId),
    check("ends_after_start", sql`${table.endsOn} >= ${table.startsOn}`),
  ],
);

// The rate for an entry is the latest one with valid_from <= spent_on.
export const assignmentRates = pgTable(
  "assignment_rates",
  {
    projectId: reference(),
    userId: reference(),
    validFrom: plainDate().notNull(),
    // Minor units of the project's currency.
    rate: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId, table.validFrom] }),
    foreignKey({
      columns: [table.projectId, table.userId],
      foreignColumns: [projectAssignments.projectId, projectAssignments.userId],
    }),
    check("rate_not_negative", sql`${table.rate} >= 0`),
  ],
);

// One row per user, task and day, with one note for the day.
// Users must be assigned to the project unless their organization's row on it is open to
// members. The app enforces this rather than the database, so it can tell the user why an
// entry was rejected.
// The rate is locked when the entry is created, so a rate that's later added for the future
// doesn't reprice logged time. Only entries on hourly projects get one. See
// migrations/0007_project_currency.sql for how it's picked. A backdated rate does reprice its period; the app does that when it adds
// the rate.
export const timeEntries = pgTable(
  "time_entries",
  {
    id: id(),
    userId: reference().references(() => users.id),
    taskId: reference().references(() => tasks.id),
    spentOn: plainDate().notNull(),
    minutes: integer().notNull(),
    notes: text(),
    // Minor units of the currency.
    rate: integer(),
    currency: char({ length: 3 }),
  },
  (table) => [
    unique().on(table.userId, table.taskId, table.spentOn),
    index("time_entries_task_id").on(table.taskId),
    check("minutes_range", sql`${table.minutes} between 0 and 1440`),
    check("rate_not_negative", sql`${table.rate} >= 0`),
    check("rate_has_currency", sql`(${table.rate} is null) = (${table.currency} is null)`),
  ],
);

// A locked month stops an organization's time entries in it from changing, so invoiced hours stay
// put. Their rates can still be corrected. Unlocking keeps the row as history;
// migrations/0004_month_locks.sql enforces the lock.
export const monthLocks = pgTable(
  "month_locks",
  {
    id: id(),
    orgId: reference().references(() => organizations.id),
    month: plainYearMonth().notNull(),
    lockedBy: reference(),
    lockedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    unlockedBy: bigint({ mode: "number" }),
    unlockedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    // Only the organization's own people may lock or unlock its months.
    foreignKey({
      name: "month_locks_locked_by_in_organization",
      columns: [table.lockedBy, table.orgId],
      foreignColumns: [users.id, users.orgId],
    }),
    foreignKey({
      name: "month_locks_unlocked_by_in_organization",
      columns: [table.unlockedBy, table.orgId],
      foreignColumns: [users.id, users.orgId],
    }),
    uniqueIndex("month_locks_one_active")
      .on(table.orgId, table.month)
      .where(sql`${table.unlockedAt} is null`),
    check("month_is_first_day", sql`extract(day from ${table.month}) = 1`),
    check("unlocked_by_and_at", sql`(${table.unlockedBy} is null) = (${table.unlockedAt} is null)`),
  ],
);

// A person's own named selection of consultants, which narrows a report to them. It belongs to the
// organization choice it was made for, a slug or a country, as the report's `organization` names it.
export const reportConsultantFilters = pgTable(
  "report_consultant_filters",
  {
    id: id(),
    ownerId: reference().references(() => users.id),
    organization: text().notNull(),
    name: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("report_consultant_filters_name_unique").on(
      table.ownerId,
      table.organization,
      sql`lower(${table.name})`,
    ),
  ],
);

export const reportConsultantFilterMembers = pgTable(
  "report_consultant_filter_members",
  {
    filterId: reference().references(() => reportConsultantFilters.id, { onDelete: "cascade" }),
    userId: reference().references(() => users.id),
  },
  (table) => [
    primaryKey({ columns: [table.filterId, table.userId] }),
    index("report_consultant_filter_members_user_id").on(table.userId),
  ],
);

// Defined in migrations/0002_time_entries_export.sql; drizzle-kit can't manage views with lateral
// joins.
export const timeEntriesExport = pgView("time_entries_export", {
  accountName: text().notNull(),
  spentDate: plainDate().notNull(),
  spentYear: integer().notNull(),
  spentMonth: integer().notNull(),
  userEmail: text().notNull(),
  userName: text().notNull(),
  clientName: text().notNull(),
  projectCode: text().notNull(),
  projectName: text().notNull(),
  taskName: text().notNull(),
  billable: boolean().notNull(),
  hours: numeric().notNull(),
  billableHours: numeric().notNull(),
  billableBaseHours: numeric().notNull(),
  billableRate: numeric({ precision: 18, scale: 2 }),
  amount: numeric(),
  spentYearWeek: integer().notNull(),
}).existing();
