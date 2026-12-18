import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import { createDatabase, rebuildDatabase } from "./client";
import {
  assignmentRates,
  clients,
  monthLocks,
  organizations,
  projectAssignments,
  projectOrganizations,
  projects,
  tasks,
  timeEntries,
  timeEntriesExport,
  users,
} from "./schema";

// The test preload points DATABASE_URL at a throwaway container.
const database = createDatabase(process.env.DATABASE_URL ?? "");

// Start empty so every run applies the full chain of migrations.
beforeAll(() => rebuildDatabase(database));
afterAll(() => database.$client.close());
beforeEach(async () => {
  await database.execute(sql`truncate organizations, clients restart identity cascade`);
});

function onlyRow<Row>(rows: Row[]) {
  const [row] = rows;
  if (!row) throw new Error("Expected a row");
  return row;
}

async function insertOrganization(slug: string) {
  return onlyRow(
    await database
      .insert(organizations)
      .values({
        slug,
        name: slug,
        legalName: slug,
        country: "NO",
        currency: "NOK",
        fullDayMinutes: 450,
      })
      .returning(),
  );
}

async function insertUser(email: string, orgId: number) {
  return onlyRow(await database.insert(users).values({ name: email, email, orgId }).returning());
}

async function insertProject() {
  const organization = await insertOrganization("variant");
  const client = onlyRow(await database.insert(clients).values({ name: "Acme" }).returning());
  const project = onlyRow(
    await database
      .insert(projects)
      .values({
        clientId: client.id,
        code: "ACME-1",
        name: "Website",
        currency: "NOK",
        billing: "hourly",
      })
      .returning(),
  );
  await database
    .insert(projectOrganizations)
    .values({ projectId: project.id, orgId: organization.id, isContractOwner: true });
  return { organization, project };
}

async function violatedConstraint(query: Promise<unknown>) {
  const error = await query.then(
    () => undefined,
    (error: Error) => error,
  );
  return (error?.cause as { constraint?: string } | undefined)?.constraint;
}

test("a project has at most one contract owner", async () => {
  const { project } = await insertProject();
  const other = await insertOrganization("other");

  expect(
    await violatedConstraint(
      database
        .insert(projectOrganizations)
        .values({ projectId: project.id, orgId: other.id, isContractOwner: true }),
    ),
  ).toBe("project_organizations_one_contract_owner");
});

test("a billable project can't be open to members, whichever side changes", async () => {
  const { organization, project } = await insertProject();
  const owner = and(
    eq(projectOrganizations.projectId, project.id),
    eq(projectOrganizations.orgId, organization.id),
  );

  expect(
    await violatedConstraint(
      database.update(projectOrganizations).set({ openToMembers: true }).where(owner),
    ),
  ).toBe("open_projects_not_billable");

  await database.transaction(async (transaction) => {
    await transaction
      .update(projects)
      .set({ billing: "non_billable", currency: null })
      .where(eq(projects.id, project.id));
    await transaction.update(projectOrganizations).set({ openToMembers: true }).where(owner);
  });
  expect(
    await violatedConstraint(
      database
        .update(projects)
        .set({ billing: "hourly", currency: "NOK" })
        .where(eq(projects.id, project.id)),
    ),
  ).toBe("open_projects_not_billable");
});

test("only users from one of the project's organizations can be assigned", async () => {
  const { organization, project } = await insertProject();
  const other = await insertOrganization("other");
  const outsider = await insertUser("kari@other.no", other.id);

  expect(
    await violatedConstraint(
      database
        .insert(projectAssignments)
        .values({ projectId: project.id, userId: outsider.id, orgId: other.id }),
    ),
  ).toBe("project_assignments_organization_on_project");

  expect(
    await violatedConstraint(
      database
        .insert(projectAssignments)
        .values({ projectId: project.id, userId: outsider.id, orgId: organization.id }),
    ),
  ).toBe("project_assignments_user_in_organization");
});

test("emails are unique regardless of case", async () => {
  const { organization } = await insertProject();
  await database
    .insert(users)
    .values({ name: "Ola", email: "ola@variant.no", orgId: organization.id });

  expect(
    await violatedConstraint(
      database
        .insert(users)
        .values({ name: "Ola", email: "Ola@Variant.no", orgId: organization.id }),
    ),
  ).toBe("users_email_unique");
});

async function insertRatedAssignment() {
  const { organization, project } = await insertProject();
  const user = await insertUser("ola@variant.no", organization.id);
  const task = onlyRow(
    await database.insert(tasks).values({ projectId: project.id, name: "Development" }).returning(),
  );
  await database
    .insert(projectAssignments)
    .values({ projectId: project.id, userId: user.id, orgId: organization.id });
  await database.insert(assignmentRates).values([
    {
      projectId: project.id,
      userId: user.id,
      validFrom: Temporal.PlainDate.from("2026-01-01"),
      rate: 100000,
    },
    {
      projectId: project.id,
      userId: user.id,
      validFrom: Temporal.PlainDate.from("2026-07-01"),
      rate: 120000,
    },
  ]);
  return { organization, project, user, task };
}

async function entryRate(userId: number, taskId: number, spentOn: string) {
  const rows = await database.execute<{ rate: number; currency: string }>(
    sql`select rate, currency from entry_rate(${userId}, ${taskId}, ${spentOn})`,
  );
  return [...rows];
}

// A day read in the wrong time zone shifts first at the edges of a month or year, and in zones far
// to either side of UTC.
for (const timeZone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
  test(`a day is stored and read back as written, even in ${timeZone}`, async () => {
    const { organization, project } = await insertProject();
    const user = await insertUser("kari@example.com", organization.id);
    const task = onlyRow(
      await database.insert(tasks).values({ projectId: project.id, name: "Build" }).returning(),
    );
    const days = ["2026-01-01", "2026-02-28", "2026-12-31", "2028-02-29"];
    const zoneBefore = process.env.TZ;
    process.env.TZ = timeZone;
    try {
      await database.insert(timeEntries).values(
        days.map((day) => ({
          userId: user.id,
          taskId: task.id,
          spentOn: Temporal.PlainDate.from(day),
          minutes: 60,
        })),
      );
      const stored = await database.execute<{ day: string }>(
        sql`select spent_on::text as day from time_entries order by spent_on`,
      );
      const read = await database
        .select({ spentOn: timeEntries.spentOn })
        .from(timeEntries)
        .orderBy(timeEntries.spentOn);

      expect(stored.map((row) => row.day)).toEqual(days);
      expect(read.map((row) => row.spentOn.toString())).toEqual(days);
    } finally {
      if (zoneBefore === undefined) delete process.env.TZ;
      else process.env.TZ = zoneBefore;
    }
  });
}

test("a new entry gets the assignment rate valid on its day, in the project's currency", async () => {
  const { project, user, task } = await insertRatedAssignment();
  // The user's organization bills in NOK, so this tells the two apart.
  await database.update(projects).set({ currency: "EUR" }).where(eq(projects.id, project.id));

  expect(await entryRate(user.id, task.id, "2025-12-31")).toEqual([]);
  expect(await entryRate(user.id, task.id, "2026-06-30")).toEqual([
    { rate: 100000, currency: "EUR" },
  ]);
  expect(await entryRate(user.id, task.id, "2026-07-01")).toEqual([
    { rate: 120000, currency: "EUR" },
  ]);
});

test("moving an entry to another task picks the rate again; changing its minutes doesn't", async () => {
  const { organization, project, user, task } = await insertRatedAssignment();
  const otherTask = onlyRow(
    await database.insert(tasks).values({ projectId: project.id, name: "Design" }).returning(),
  );
  const internalClient = onlyRow(
    await database.insert(clients).values({ name: "Variant" }).returning(),
  );
  const internalProject = onlyRow(
    await database
      .insert(projects)
      .values({
        clientId: internalClient.id,
        code: "VAR1000",
        name: "Drift",
        billing: "non_billable",
      })
      .returning(),
  );
  await database
    .insert(projectOrganizations)
    .values({ projectId: internalProject.id, orgId: organization.id });
  const unratedTask = onlyRow(
    await database
      .insert(tasks)
      .values({ projectId: internalProject.id, name: "Admin" })
      .returning(),
  );
  // A rate that differs from the list, like one copied from Harvest.
  const entry = onlyRow(
    await database
      .insert(timeEntries)
      .values({
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-07-01"),
        minutes: 60,
        rate: 99900,
        currency: "NOK",
      })
      .returning(),
  );
  const priceAfter = async (change: Partial<typeof timeEntries.$inferInsert>) => {
    const { rate, currency } = onlyRow(
      await database
        .update(timeEntries)
        .set(change)
        .where(eq(timeEntries.id, entry.id))
        .returning(),
    );
    return { rate, currency };
  };

  expect(await priceAfter({ minutes: 90 })).toEqual({ rate: 99900, currency: "NOK" });
  expect(await priceAfter({ taskId: otherTask.id })).toEqual({ rate: 120000, currency: "NOK" });
  expect(await priceAfter({ taskId: unratedTask.id })).toEqual({ rate: null, currency: null });
});

test("a rate needs a currency", async () => {
  const { user, task } = await insertRatedAssignment();

  expect(
    await violatedConstraint(
      database.insert(timeEntries).values({
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-07-01"),
        minutes: 60,
        rate: 1,
      }),
    ),
  ).toBe("rate_has_currency");
});

test("the export prices an entry with its locked rate", async () => {
  const { user, task } = await insertRatedAssignment();
  await database.insert(timeEntries).values([
    {
      userId: user.id,
      taskId: task.id,
      spentOn: Temporal.PlainDate.from("2026-07-01"),
      minutes: 90,
      rate: 150000,
      currency: "NOK",
    },
    {
      userId: user.id,
      taskId: task.id,
      spentOn: Temporal.PlainDate.from("2026-07-02"),
      minutes: 90,
    },
  ]);

  const rows = await database
    .select({
      spentDate: timeEntriesExport.spentDate,
      billableRate: timeEntriesExport.billableRate,
      amount: timeEntriesExport.amount,
    })
    .from(timeEntriesExport)
    .orderBy(timeEntriesExport.spentDate);

  expect(rows).toEqual([
    {
      spentDate: Temporal.PlainDate.from("2026-07-01"),
      billableRate: "1500.00",
      amount: "2250.00",
    },
    { spentDate: Temporal.PlainDate.from("2026-07-02"), billableRate: null, amount: null },
  ]);
});

test("the export carries the ids and organization the reporting import keys rows by", async () => {
  const { organization, project, user, task } = await insertRatedAssignment();
  const entry = onlyRow(
    await database
      .insert(timeEntries)
      .values({
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-07-01"),
        minutes: 60,
      })
      .returning(),
  );

  const rows = await database
    .select({
      orgId: timeEntriesExport.orgId,
      entryId: timeEntriesExport.entryId,
      userId: timeEntriesExport.userId,
      clientId: timeEntriesExport.clientId,
      projectId: timeEntriesExport.projectId,
      taskId: timeEntriesExport.taskId,
      orgSlug: timeEntriesExport.orgSlug,
      orgCountry: timeEntriesExport.orgCountry,
    })
    .from(timeEntriesExport);

  expect(rows).toEqual([
    {
      orgId: organization.id,
      entryId: entry.id,
      userId: user.id,
      clientId: project.clientId,
      projectId: project.id,
      taskId: task.id,
      orgSlug: organization.slug,
      orgCountry: organization.country,
    },
  ]);
});

test("a project's billing and currency can't change once time is logged on it", async () => {
  const { project, user, task } = await insertRatedAssignment();
  const setBilling = (billing: "hourly" | "fixed_fee") =>
    database.update(projects).set({ billing }).where(eq(projects.id, project.id));

  await setBilling("fixed_fee");
  await setBilling("hourly");
  await database.insert(timeEntries).values({
    userId: user.id,
    taskId: task.id,
    spentOn: Temporal.PlainDate.from("2026-07-01"),
    minutes: 60,
  });

  expect(await violatedConstraint(setBilling("fixed_fee"))).toBe(
    "project_billing_fixed_once_logged",
  );
  expect(
    await violatedConstraint(
      database.update(projects).set({ currency: "SEK" }).where(eq(projects.id, project.id)),
    ),
  ).toBe("project_billing_fixed_once_logged");
});

test("fixed fee time is billable, but only hourly time is priced", async () => {
  const { project, user, task } = await insertRatedAssignment();
  await database.update(projects).set({ billing: "fixed_fee" }).where(eq(projects.id, project.id));

  expect(await entryRate(user.id, task.id, "2026-07-01")).toEqual([]);
  // A rate written by hand still doesn't reach the export.
  await database.insert(timeEntries).values({
    userId: user.id,
    taskId: task.id,
    spentOn: Temporal.PlainDate.from("2026-07-01"),
    minutes: 90,
    rate: 150000,
    currency: "NOK",
  });
  const rows = await database
    .select({
      billable: timeEntriesExport.billable,
      billableHours: timeEntriesExport.billableHours,
      billableRate: timeEntriesExport.billableRate,
      amount: timeEntriesExport.amount,
    })
    .from(timeEntriesExport);

  expect(rows).toEqual([
    { billable: true, billableHours: "1.50", billableRate: null, amount: null },
  ]);
});

test("the export leaves time on projects that don't count out of billable base hours", async () => {
  const { organization, user } = await insertRatedAssignment();
  const internalClient = onlyRow(
    await database.insert(clients).values({ name: "Variant" }).returning(),
  );
  const internalTask = async (code: string, countsTowardBillableBase: boolean) => {
    const project = onlyRow(
      await database
        .insert(projects)
        .values({
          clientId: internalClient.id,
          code,
          name: code,
          billing: "non_billable",
          countsTowardBillableBase,
        })
        .returning(),
    );
    await database
      .insert(projectOrganizations)
      .values({ projectId: project.id, orgId: organization.id });
    return onlyRow(
      await database.insert(tasks).values({ projectId: project.id, name: code }).returning(),
    );
  };
  const administration = await internalTask("VAR1001", true);
  const vacation = await internalTask("FER1000", false);
  await database.insert(timeEntries).values([
    {
      userId: user.id,
      taskId: administration.id,
      spentOn: Temporal.PlainDate.from("2026-07-01"),
      minutes: 90,
    },
    {
      userId: user.id,
      taskId: vacation.id,
      spentOn: Temporal.PlainDate.from("2026-07-02"),
      minutes: 450,
    },
  ]);

  const rows = await database
    .select({
      projectCode: timeEntriesExport.projectCode,
      billableHours: timeEntriesExport.billableHours,
      billableBaseHours: timeEntriesExport.billableBaseHours,
    })
    .from(timeEntriesExport)
    .orderBy(timeEntriesExport.spentDate);

  expect(rows).toEqual([
    { projectCode: "VAR1001", billableHours: "0", billableBaseHours: "1.50" },
    { projectCode: "FER1000", billableHours: "0", billableBaseHours: "0" },
  ]);
});

test("a billable project counts toward billable base hours", async () => {
  const client = onlyRow(await database.insert(clients).values({ name: "Acme" }).returning());

  expect(
    await violatedConstraint(
      database.insert(projects).values({
        clientId: client.id,
        code: "ACME-1",
        name: "Website",
        currency: "NOK",
        billing: "hourly",
        countsTowardBillableBase: false,
      }),
    ),
  ).toBe("billable_projects_count_toward_base");
});

async function rejection(query: Promise<unknown>) {
  return query.then(
    () => undefined,
    (error: Error) => (error.cause as Error | undefined)?.message,
  );
}

test("a locked month rejects changes to its entries until it's unlocked", async () => {
  const { organization, user, task } = await insertRatedAssignment();
  const [september, october] = await database
    .insert(timeEntries)
    .values([
      {
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-09-30"),
        minutes: 60,
      },
      {
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-10-01"),
        minutes: 60,
      },
    ])
    .returning();
  if (!september || !october) throw new Error("Expected two entries");
  const lock = onlyRow(
    await database
      .insert(monthLocks)
      .values({
        orgId: organization.id,
        month: Temporal.PlainYearMonth.from("2026-10"),
        lockedBy: user.id,
      })
      .returning(),
  );
  const locked = "Time entries in 2026-10 are locked";

  expect(
    await rejection(
      database.insert(timeEntries).values({
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-10-31"),
        minutes: 60,
      }),
    ),
  ).toBe(locked);
  expect(
    await rejection(
      database.update(timeEntries).set({ minutes: 90 }).where(eq(timeEntries.id, october.id)),
    ),
  ).toBe(locked);
  expect(
    await rejection(
      database
        .update(timeEntries)
        .set({ spentOn: Temporal.PlainDate.from("2026-09-29") })
        .where(eq(timeEntries.id, october.id)),
    ),
  ).toBe(locked);
  expect(
    await rejection(
      database
        .update(timeEntries)
        .set({ spentOn: Temporal.PlainDate.from("2026-10-02") })
        .where(eq(timeEntries.id, september.id)),
    ),
  ).toBe(locked);
  expect(await rejection(database.delete(timeEntries).where(eq(timeEntries.id, october.id)))).toBe(
    locked,
  );
  // Other months stay open.
  await database.update(timeEntries).set({ minutes: 90 }).where(eq(timeEntries.id, september.id));

  await database
    .update(monthLocks)
    .set({ unlockedBy: user.id, unlockedAt: new Date() })
    .where(eq(monthLocks.id, lock.id));

  const reopened = await database
    .update(timeEntries)
    .set({ minutes: 90 })
    .where(eq(timeEntries.id, october.id))
    .returning({ minutes: timeEntries.minutes });
  expect(reopened).toEqual([{ minutes: 90 }]);
});

test("a locked month still lets an entry's rate be corrected, but nothing else with it", async () => {
  const { organization, user, task } = await insertRatedAssignment();
  const entry = onlyRow(
    await database
      .insert(timeEntries)
      .values({
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-10-01"),
        minutes: 60,
      })
      .returning(),
  );
  await database.insert(monthLocks).values({
    orgId: organization.id,
    month: Temporal.PlainYearMonth.from("2026-10"),
    lockedBy: user.id,
  });

  await database
    .update(timeEntries)
    .set({ rate: 130000, currency: "NOK" })
    .where(eq(timeEntries.id, entry.id));
  expect(
    await rejection(
      database
        .update(timeEntries)
        .set({ rate: 140000, currency: "NOK", minutes: 90 })
        .where(eq(timeEntries.id, entry.id)),
    ),
  ).toBe("Time entries in 2026-10 are locked");
});

test("a month has at most one active lock per organization", async () => {
  const { organization, user } = await insertRatedAssignment();
  const lock = {
    orgId: organization.id,
    month: Temporal.PlainYearMonth.from("2026-10"),
    lockedBy: user.id,
  };
  const first = onlyRow(await database.insert(monthLocks).values(lock).returning());

  expect(await violatedConstraint(database.insert(monthLocks).values(lock))).toBe(
    "month_locks_one_active",
  );

  await database
    .update(monthLocks)
    .set({ unlockedBy: user.id, unlockedAt: new Date() })
    .where(eq(monthLocks.id, first.id));
  await database.insert(monthLocks).values(lock);
});

test("a locked month raises its own error code, so the app can tell it apart", async () => {
  const { organization, user, task } = await insertRatedAssignment();
  await database.insert(monthLocks).values({
    orgId: organization.id,
    month: Temporal.PlainYearMonth.from("2026-10"),
    lockedBy: user.id,
  });
  const error = await database
    .insert(timeEntries)
    .values({
      userId: user.id,
      taskId: task.id,
      spentOn: Temporal.PlainDate.from("2026-10-01"),
      minutes: 60,
    })
    .then(
      () => undefined,
      (error: Error) => error,
    );
  expect((error?.cause as { errno?: string } | undefined)?.errno).toBe("TL001");
});

test("only the organization's own people lock or unlock its months", async () => {
  const { organization, user } = await insertRatedAssignment();
  const other = await insertOrganization("other");
  expect(
    await violatedConstraint(
      database.insert(monthLocks).values({
        orgId: other.id,
        month: Temporal.PlainYearMonth.from("2026-10"),
        lockedBy: user.id,
      }),
    ),
  ).toBe("month_locks_locked_by_in_organization");

  const lock = onlyRow(
    await database
      .insert(monthLocks)
      .values({
        orgId: organization.id,
        month: Temporal.PlainYearMonth.from("2026-10"),
        lockedBy: user.id,
      })
      .returning(),
  );
  const [outsider] = await database
    .insert(users)
    .values({ name: "Outsider", email: "outsider@variant.no", orgId: other.id })
    .returning();
  expect(
    await violatedConstraint(
      database
        .update(monthLocks)
        .set({ unlockedBy: outsider?.id, unlockedAt: new Date() })
        .where(eq(monthLocks.id, lock.id)),
    ),
  ).toBe("month_locks_unlocked_by_in_organization");
});

test("a lock covers only its organization's entries", async () => {
  const { user, task } = await insertRatedAssignment();
  const other = await insertOrganization("other");
  const [manager] = await database
    .insert(users)
    .values({ name: "Manager", email: "manager@variant.no", orgId: other.id })
    .returning();
  await database.insert(monthLocks).values({
    orgId: other.id,
    month: Temporal.PlainYearMonth.from("2026-10"),
    lockedBy: manager?.id ?? 0,
  });

  expect(
    await rejection(
      database.insert(timeEntries).values({
        userId: user.id,
        taskId: task.id,
        spentOn: Temporal.PlainDate.from("2026-10-01"),
        minutes: 60,
      }),
    ),
  ).toBeUndefined();
});
