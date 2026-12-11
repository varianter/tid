import { todayInOslo } from "@tid/calendar/osloClock";
import { organizations, users } from "@tid/db/schema";
import { and, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { database } from "../../framework/database";

/**
 * Everyone who hasn't left, sorted by organization so they group, or only those in `orgIds`.
 * `alreadyChosen` are included even if they have left, so a form that shows them doesn't drop
 * them on save.
 */
export const listCurrentPeople = (alreadyChosen: number[], orgIds?: number[]) =>
  database
    .select({ id: users.id, name: users.name, orgName: organizations.name })
    .from(users)
    .innerJoin(organizations, eq(organizations.id, users.orgId))
    .where(
      and(
        orgIds === undefined ? undefined : inArray(users.orgId, orgIds),
        or(
          isNull(users.lastDay),
          gte(users.lastDay, todayInOslo()),
          inArray(users.id, alreadyChosen),
        ),
      ),
    )
    .orderBy(organizations.name, users.name);
