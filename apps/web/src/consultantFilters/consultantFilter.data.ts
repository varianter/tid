import { reportConsultantFilterMembers, reportConsultantFilters } from "@tid/db/schema";
import { and, eq, ne, sql } from "drizzle-orm";
import { database } from "../framework/database";

/** A person's named selection of consultants, for the organization choice it was made for. */
export type ConsultantFilter = {
  id: number;
  name: string;
  organization: string;
  memberIds: number[];
};

/** The filters `ownerId` saved for `organization`, by name. */
export const listConsultantFilters = (ownerId: number, organization: string) =>
  database
    .select({ id: reportConsultantFilters.id, name: reportConsultantFilters.name })
    .from(reportConsultantFilters)
    .where(
      and(
        eq(reportConsultantFilters.ownerId, ownerId),
        eq(reportConsultantFilters.organization, organization),
      ),
    )
    .orderBy(reportConsultantFilters.name);

/** The filter, if `ownerId` saved it. Nobody sees another person's filters. */
export async function findConsultantFilter(
  ownerId: number,
  filterId: number,
): Promise<ConsultantFilter | undefined> {
  const rows = await database
    .select({
      id: reportConsultantFilters.id,
      name: reportConsultantFilters.name,
      organization: reportConsultantFilters.organization,
      memberId: reportConsultantFilterMembers.userId,
    })
    .from(reportConsultantFilters)
    .leftJoin(
      reportConsultantFilterMembers,
      eq(reportConsultantFilterMembers.filterId, reportConsultantFilters.id),
    )
    .where(
      and(eq(reportConsultantFilters.id, filterId), eq(reportConsultantFilters.ownerId, ownerId)),
    );
  const [first] = rows;
  if (!first) return undefined;
  const { id, name, organization } = first;
  const memberIds = rows.flatMap(({ memberId }) => (memberId === null ? [] : [memberId]));
  return { id, name, organization, memberIds };
}

/** Whether the owner has another filter by `name` for the organization, whatever its case. */
async function isNameTaken(
  { ownerId, organization, name }: { ownerId: number; organization: string; name: string },
  filterId?: number,
) {
  const [taken] = await database
    .select({ id: reportConsultantFilters.id })
    .from(reportConsultantFilters)
    .where(
      and(
        eq(reportConsultantFilters.ownerId, ownerId),
        eq(reportConsultantFilters.organization, organization),
        sql`lower(${reportConsultantFilters.name}) = lower(${name})`,
        filterId === undefined ? undefined : ne(reportConsultantFilters.id, filterId),
      ),
    );
  return taken !== undefined;
}

/**
 * Creates the filter, or renames the one `filterId` names, with these members. Returns its id, or
 * `nameTaken` when the owner already has a filter by that name for the organization.
 */
export async function saveConsultantFilter(
  filter: Omit<ConsultantFilter, "id"> & { ownerId: number },
  filterId?: number,
): Promise<{ id: number } | "nameTaken"> {
  if (await isNameTaken(filter, filterId)) return "nameTaken";
  const { ownerId, organization, name, memberIds } = filter;
  return database.transaction(async (transaction) => {
    const [saved] =
      filterId === undefined
        ? await transaction
            .insert(reportConsultantFilters)
            .values({ ownerId, organization, name })
            .returning({ id: reportConsultantFilters.id })
        : await transaction
            .update(reportConsultantFilters)
            .set({ name })
            .where(
              and(
                eq(reportConsultantFilters.id, filterId),
                eq(reportConsultantFilters.ownerId, ownerId),
              ),
            )
            .returning({ id: reportConsultantFilters.id });
    if (!saved) throw new Error(`No filter ${filterId} for user ${ownerId}`);
    await transaction
      .delete(reportConsultantFilterMembers)
      .where(eq(reportConsultantFilterMembers.filterId, saved.id));
    await transaction
      .insert(reportConsultantFilterMembers)
      .values(memberIds.map((userId) => ({ filterId: saved.id, userId })));
    return saved;
  });
}

/** Deletes the filter with its members. */
export const deleteConsultantFilter = (ownerId: number, filterId: number) =>
  database
    .delete(reportConsultantFilters)
    .where(
      and(eq(reportConsultantFilters.id, filterId), eq(reportConsultantFilters.ownerId, ownerId)),
    );
