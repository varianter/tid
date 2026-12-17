import { findOrganizationBySlug } from "../organizations/organization.data";
import type { User } from "../users/user";
import { countryVisibility } from "./manager";

/** The organization, unless it's in a country the user may not see. */
export async function findVisibleOrganization(user: User, slug: string) {
  const organization = await findOrganizationBySlug(slug);
  return organization && countryVisibility(user)(organization.country) ? organization : undefined;
}
