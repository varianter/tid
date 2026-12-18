import { Button, Select } from "@tid/ui";
import { usePageSearch } from "../framework/filter";

export type Teammate = { id: number; name: string };

const field = "teammate";

/**
 * Opens a teammate's timesheet, so a manager can register hours on their behalf. The first option
 * is the viewer's own timesheet, which reads "Teammate" while it's open, as a prompt to pick one.
 */
export function TeammateSelect({
  teammates,
  viewerId,
  selected,
}: {
  teammates: Teammate[];
  viewerId: number;
  selected: number;
}) {
  const own = { value: viewerId, label: selected === viewerId ? "Teammate" : "Your timesheet" };
  return (
    <auto-submit>
      <form method="get" class="stack-h flex-nowrap gap-3xs">
        {[...usePageSearch()].map(([name, value]) =>
          name === field ? null : <input type="hidden" name={name} value={value} />,
        )}
        <Select
          name={field}
          aria-label="Teammate"
          data-size="small"
          selected={selected}
          options={[
            own,
            ...teammates
              .filter(({ id }) => id !== viewerId)
              .map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
        <noscript>
          <Button type="submit" data-size="small">
            Show
          </Button>
        </noscript>
      </form>
    </auto-submit>
  );
}
