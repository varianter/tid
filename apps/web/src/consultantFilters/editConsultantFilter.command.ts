import type { User } from "../domain/users/user";
import { changesSaved } from "../framework/flash";
import { formAction } from "../framework/formAction";
import { idParam } from "../framework/pageUrl";
import { returnTo } from "../framework/returnTo";
import { findConsultantFilter, saveConsultantFilter } from "./consultantFilter.data";
import {
  ConsultantFilterFormPage,
  consultantFilterForm,
  nameTaken,
  notAConsultant,
} from "./consultantFilter.form";
import { loadConsultantChoices } from "./consultantFilterChoices.data";
import { fallbackReportPath } from "./consultantFilters.url";

export const editConsultantFilter = formAction({
  schema: consultantFilterForm,
  // Another person's filter is not found, rather than forbidden, so its id says nothing about it.
  loader: async (c) => {
    const filterId = idParam.safeParse(c.req.param("filterId")).data;
    const owner: User = c.get("user");
    const filter =
      filterId === undefined ? undefined : await findConsultantFilter(owner.id, filterId);
    if (!filter) return c.notFound();
    const choices = await loadConsultantChoices(c, filter.organization, filter.memberIds);
    if (!choices) return c.notFound();
    return {
      filter,
      organizationName: choices.organization.name,
      candidates: choices.candidates,
      returnTo: returnTo(c) ?? fallbackReportPath(filter.organization, filter.id),
    };
  },
  onSubmit: async (c, { name, userId }, { filter, candidates, returnTo: back }) => {
    if (!userId.every((id) => candidates.some((candidate) => candidate.id === id)))
      return notAConsultant;
    const owner: User = c.get("user");
    const saved = await saveConsultantFilter(
      {
        ownerId: owner.id,
        organization: filter.organization,
        name,
        memberIds: [...new Set(userId)],
      },
      filter.id,
    );
    if (saved === "nameTaken") return nameTaken;
    return { redirect: back, flash: changesSaved };
  },
  view: ConsultantFilterFormPage,
});
