import { z } from "zod";
import { consultantFilterField } from "../consultantFilters/consultantFilterSelect";
import { organizationField } from "../domain/organizations/organizationFilter";
import { monthField } from "../framework/calendarParams";
import { pageUrl } from "../framework/pageUrl";
import { fixedPriceField } from "../projects/fixedPriceFilter";
import { billableField } from "./billableFilter";

export const tabs = ["overview", "consultants"] as const;
export type Tab = (typeof tabs)[number];

export const reportUrl = pageUrl(
  "/reports",
  z.object({
    ...organizationField,
    ...monthField,
    tab: z.enum(tabs).catch(tabs[0]),
    ...billableField,
    ...fixedPriceField,
    // Last, so a form returning to the report can add it without reordering the query.
    ...consultantFilterField,
  }),
);
