import type { User } from "../domain/users/user";
import { formAction } from "../framework/formAction";
import { idParam } from "../framework/pageUrl";
import { returnTo } from "../framework/returnTo";
import {
  deleteConsultantFilter as deleteFilter,
  findConsultantFilter,
} from "./consultantFilter.data";
import { fallbackReportPath } from "./consultantFilters.url";
import {
  DeleteConsultantFilterFormPage,
  deleteConsultantFilterForm,
} from "./deleteConsultantFilter.form";

export const deleteConsultantFilter = formAction({
  schema: deleteConsultantFilterForm,
  loader: async (c) => {
    const filterId = idParam.safeParse(c.req.param("filterId")).data;
    const owner: User = c.get("user");
    const filter =
      filterId === undefined ? undefined : await findConsultantFilter(owner.id, filterId);
    if (!filter) return c.notFound();
    return { filter, returnTo: returnTo(c) ?? fallbackReportPath(filter.organization) };
  },
  onSubmit: async (c, _form, { filter, returnTo: back }) => {
    const owner: User = c.get("user");
    await deleteFilter(owner.id, filter.id);
    return { redirect: back, flash: { title: `${filter.name} deleted` } };
  },
  view: DeleteConsultantFilterFormPage,
});
