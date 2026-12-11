import type { Context } from "hono";
import { findOrganizationFilter } from "../domain/organizations/organizationFilter";
import type { User } from "../domain/users/user";
import { listCurrentPeople } from "../domain/users/user.data";

/**
 * What a filter's form offers for the organization choice it's for: its current consultants, with
 * those already chosen ticked. A failed submit keeps what was ticked, which the form's state
 * doesn't, since it drops repeated fields. Undefined for a choice the user may not see.
 */
export async function loadConsultantChoices(
  c: Context,
  organizationValue: string,
  memberIds: number[],
) {
  const user: User = c.get("user");
  const organizationFilter = await findOrganizationFilter(user, organizationValue);
  if (!organizationFilter) return undefined;
  const organization = organizationFilter.selected;
  const ticked = c.req.method === "POST" ? await postedUserIds(c) : memberIds;
  const people = await listCurrentPeople(
    memberIds,
    organization.organizations.map(({ id }) => id),
  );
  return {
    organization,
    candidates: people.map((person) => ({ ...person, chosen: ticked.includes(person.id) })),
  };
}

async function postedUserIds(c: Context) {
  const { userId } = await c.req.parseBody({ all: true });
  return [userId ?? []].flat().map(Number);
}
