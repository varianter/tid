import type { User } from "../domain/users/user";
import { formAction } from "../framework/formAction";
import { returnTo } from "../framework/returnTo";
import { saveConsultantFilter } from "./consultantFilter.data";
import {
  ConsultantFilterFormPage,
  consultantFilterForm,
  nameTaken,
  notAConsultant,
} from "./consultantFilter.form";
import { loadConsultantChoices } from "./consultantFilterChoices.data";
import { fallbackReportPath } from "./consultantFilters.url";

export const newConsultantFilter = formAction({
  schema: consultantFilterForm,
  loader: async (c) => {
    const organizationValue = c.req.query("organization");
    if (!organizationValue) return c.notFound();
    const choices = await loadConsultantChoices(c, organizationValue, []);
    if (!choices) return c.notFound();
    return {
      organizationName: choices.organization.name,
      organizationValue,
      candidates: choices.candidates,
      returnTo: returnTo(c) ?? fallbackReportPath(organizationValue),
    };
  },
  onSubmit: async (c, { name, userId }, { organizationValue, candidates }) => {
    if (!userId.every((id) => candidates.some((candidate) => candidate.id === id)))
      return notAConsultant;
    const owner: User = c.get("user");
    const saved = await saveConsultantFilter({
      ownerId: owner.id,
      organization: organizationValue,
      name,
      memberIds: [...new Set(userId)],
    });
    if (saved === "nameTaken") return nameTaken;
    return {
      redirect:
        returnTo(c, { consultants: String(saved.id) }) ??
        fallbackReportPath(organizationValue, saved.id),
      flash: { title: `${name} created` },
    };
  },
  view: ConsultantFilterFormPage,
});
