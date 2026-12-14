import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { consultantPath } from "../consultants/consultants.url";
import { managesOrganization } from "../domain/managers/manager";
import type { UserEnv } from "../domain/users/user";
import { changesSaved } from "../framework/flash";
import { formAction } from "../framework/formAction";
import { idParam } from "../framework/pageUrl";
import { loadConsultant, setFullDaysExpected } from "./expectedHours.data";
import { SetExpectedHoursFormPage, setExpectedHoursForm } from "./setExpectedHours.form";

// It applies to every month, locked ones too, since only what hours are measured against changes.
export const setExpectedHours = formAction({
  schema: setExpectedHoursForm,
  loader: async (c: Context<UserEnv>) => {
    const userId = idParam.safeParse(c.req.param("userId"));
    if (!userId.success) return c.notFound();
    const consultant = await loadConsultant(userId.data);
    if (!consultant) return c.notFound();
    if (!managesOrganization(c.get("user"), consultant.orgId)) {
      throw new HTTPException(403, { message: "Only the consultant's own managers can do this" });
    }
    return { consultant, cancel: consultantPath(consultant.id) };
  },
  onSubmit: async (_c, { expectedHours }, { consultant, cancel }) => {
    await setFullDaysExpected(consultant.id, expectedHours === "fullDays");
    return { redirect: cancel, flash: changesSaved };
  },
  view: SetExpectedHoursFormPage,
});
