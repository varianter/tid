import { formatMonth } from "@tid/calendar/dateDisplay";
import { thisMonthInOslo } from "@tid/calendar/osloClock";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { consultantPath } from "../consultants/consultants.url";
import { loadFixedMonthlyHours } from "../domain/capacity/fixedMonthlyHours.data";
import { managesOrganization } from "../domain/managers/manager";
import type { UserEnv } from "../domain/users/user";
import { changesSaved } from "../framework/flash";
import { formAction } from "../framework/formAction";
import { idParam } from "../framework/pageUrl";
import { findLockFrom } from "../monthClose/monthLock.data";
import { loadConsultant, setExpectedHoursFrom } from "./expectedHours.data";
import { SetExpectedHoursFormPage, setExpectedHoursForm } from "./setExpectedHours.form";

// For someone who works a set number of hours a month, like an internal cleaner, so they aren't
// shown as missing the hours of a full-time month.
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
    const fixedHours = (await loadFixedMonthlyHours([consultant.id])).get(consultant.id) ?? [];
    return {
      consultant,
      fixedHours,
      thisMonth: thisMonthInOslo(),
      cancel: consultantPath(consultant.id),
    };
  },
  onSubmit: async (_c, { expectedHours, hours, fromMonth }, { consultant }) => {
    if (expectedHours === "fixed" && hours === 0) {
      return { fieldErrors: { hours: ["Enter the hours they work a month"] } };
    }
    // Locked months keep the numbers they were closed with.
    const lockedMonth = await findLockFrom(consultant.orgId, fromMonth);
    if (lockedMonth) {
      return {
        formError: `${formatMonth(lockedMonth)} is locked, so expected hours can't change from ${formatMonth(fromMonth)}. Choose a later month.`,
      };
    }
    await setExpectedHoursFrom(consultant.id, fromMonth, expectedHours === "fixed" ? hours : null);
    return { redirect: consultantPath(consultant.id, fromMonth), flash: changesSaved };
  },
  view: SetExpectedHoursFormPage,
});
