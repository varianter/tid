import { todayInOslo } from "@tid/calendar/osloClock";
import { organizations, userRoles, users } from "@tid/db/schema";
import { and, eq, exists, getTableColumns, gte, inArray, isNull, or } from "drizzle-orm";
import { database } from "../../framework/database";
import type { User } from "./user";

// One query for everything a `User` holds, since login runs it on every request.
export const selectUsers = () =>
  database
    .select({
      ...getTableColumns(users),
      organization: getTableColumns(organizations),
      isManager: exists(
        database
          .select()
          .from(userRoles)
          .where(and(eq(userRoles.userId, users.id), eq(userRoles.role, "manager"))),
      ).mapWith(Boolean),
    })
    .from(users)
    .innerJoin(organizations, eq(organizations.id, users.orgId));

export async function findUserById(userId: number): Promise<User | undefined> {
  const [user] = await selectUsers().where(eq(users.id, userId));
  return user;
}

/**
 * Everyone who hasn't left, sorted by organization so they group, or only those in `orgId`.
 * `alreadyChosen` are included even if they have left, so a form that shows them doesn't drop
 * them on save.
 */
export const listCurrentPeople = (alreadyChosen: number[], orgId?: number) =>
  database
    .select({ id: users.id, name: users.name, orgName: organizations.name })
    .from(users)
    .innerJoin(organizations, eq(organizations.id, users.orgId))
    .where(
      and(
        orgId === undefined ? undefined : eq(users.orgId, orgId),
        or(
          isNull(users.lastDay),
          gte(users.lastDay, todayInOslo()),
          inArray(users.id, alreadyChosen),
        ),
      ),
    )
    .orderBy(organizations.name, users.name);
