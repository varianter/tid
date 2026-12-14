import { z } from "zod";
import { organizationField } from "../domain/organizations/organizationFilter";
import { monthChoiceField } from "../framework/calendarParams";
import { pageUrl } from "../framework/pageUrl";
import { fixedPriceField } from "../projects/fixedPriceFilter";
import { billableField } from "./billableFilter";
import { consultantsField } from "./consultantFilter";

export const tabs = ["overview", "consultants"] as const;
export type Tab = (typeof tabs)[number];

export const reportUrl = pageUrl(
  "/reports",
  z.object({
    ...organizationField,
    ...monthChoiceField,
    tab: z.enum(tabs).catch(tabs[0]),
    ...billableField,
    ...fixedPriceField,
    ...consultantsField,
  }),
);
