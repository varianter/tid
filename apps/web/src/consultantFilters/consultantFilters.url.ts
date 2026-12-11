import { withQuery } from "../framework/returnTo";

const consultantFiltersPath = "/reports/consultant-filters";

/** Each form takes the report it was opened from as `returnTo`, so it goes back to the same view. */
export const newConsultantFilterPath = (organization: string, returnTo: string) =>
  withQuery(`${consultantFiltersPath}/new`, { organization, returnTo });

export const editConsultantFilterPath = (filterId: number, returnTo: string) =>
  withQuery(`${consultantFiltersPath}/${filterId}/edit`, { returnTo });

export const deleteConsultantFilterPath = (filterId: number, returnTo: string) =>
  withQuery(`${consultantFiltersPath}/${filterId}/delete`, { returnTo });

/** Where a filter's form goes back to when it wasn't opened from a report. */
export const fallbackReportPath = (organization: string, consultants?: number) =>
  withQuery("/reports", {
    organization,
    ...(consultants === undefined ? {} : { consultants: String(consultants) }),
  });
