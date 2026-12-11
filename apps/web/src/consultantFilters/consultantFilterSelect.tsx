import { Label, Select } from "@tid/ui";
import { FilterForm } from "../framework/filter";
import { idParam } from "../framework/pageUrl";

const field = "consultants";

/** `?consultants=<id>` narrows a report to a saved filter's consultants; without it, everyone. Spread into a page's query. */
export const consultantFilterField = { [field]: idParam.optional().catch(undefined) };

/** Picks one of the viewer's saved filters, or everyone. */
export function ConsultantFilterSelect({
  filters,
  selected,
}: {
  filters: { id: number; name: string }[];
  selected: number | undefined;
}) {
  return (
    <FilterForm field={field}>
      <Label for={field}>Consultants</Label>
      <Select
        id={field}
        name={field}
        data-size="small"
        selected={selected ?? ""}
        options={[
          { value: "", label: "All consultants" },
          ...filters.map(({ id, name }) => ({ value: String(id), label: name })),
        ]}
      />
    </FilterForm>
  );
}
