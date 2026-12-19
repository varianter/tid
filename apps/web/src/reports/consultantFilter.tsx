import { Button, Checkbox, Icon, Label, Popover } from "@tid/ui";
import { z } from "zod";
import { FilterForm } from "../framework/filter";

const field = "consultants";

/**
 * `?consultants=<id>,<id>` narrows a page to those consultants; without it, everyone.
 * Sorted, so a choice has one address to bookmark. Spread into a page's query.
 */
export const consultantsField = {
  [field]: z
    .codec(z.string().optional(), z.array(z.number()).optional(), {
      decode: (value) => {
        const ids = [...new Set((value ?? "").split(",").filter(Boolean).map(Number))]
          .filter(Number.isSafeInteger)
          .sort((a, b) => a - b);
        return ids.length === 0 ? undefined : ids;
      },
      encode: (ids) => ids?.join(","),
    })
    .catch(undefined),
};

type Consultant = { id: number; name: string; orgName: string };

/**
 * Ticks the consultants to show, and shows them with one submit, so picking a few doesn't reload
 * the page for each. Clearing goes back to everyone.
 */
export function ConsultantFilter({
  consultants,
  chosen,
  everyoneHref,
}: {
  /** Sorted by organization, so they group when there are several. */
  consultants: Consultant[];
  chosen: number[] | undefined;
  /** The page without the filter. */
  everyoneHref: string;
}) {
  const chosenIds = chosen ?? [];
  const shown = consultants.filter((consultant) => chosenIds.includes(consultant.id));
  const organizations = [...Map.groupBy(consultants, (consultant) => consultant.orgName)];
  return (
    <div class="stack-h flex-nowrap items-center gap-3xs">
      <Label for="consultant-filter-toggle">Consultants</Label>
      <Button
        id="consultant-filter-toggle"
        type="button"
        popovertarget="consultant-filter"
        data-variant="outlined"
        data-size="small"
        class="gap-2xs"
      >
        <Icon class="fs-xs" name="group" />
        {chosenIds.length === 0
          ? "All"
          : shown.length === 1
            ? shown[0]?.name
            : `${chosenIds.length} chosen`}
      </Button>
      <Popover
        id="consultant-filter"
        class="my-2xs"
        data-type="tooltip"
        data-side="bottom"
        data-align="left"
      >
        <FilterForm
          field={field}
          submit="Show"
          class="stack-v flex-nowrap gap-s surface-base b-all bc-subtle br-m shadow-mid p-s w-max-3"
        >
          <div class="stack-v flex-nowrap gap-2xs of-auto" style="max-height: 50svh;">
            {organizations.map(([orgName, people]) => (
              <>
                {organizations.length > 1 && <span class="fs-s ink-subtle">{orgName}</span>}
                {people.map((consultant) => (
                  <Label for={`consultant-${consultant.id}`} class="stack-h items-center gap-2xs">
                    <Checkbox
                      id={`consultant-${consultant.id}`}
                      name={field}
                      value={String(consultant.id)}
                      checked={chosenIds.includes(consultant.id)}
                    />
                    {consultant.name}
                  </Label>
                ))}
              </>
            ))}
          </div>
          {chosenIds.length > 0 && (
            <a href={everyoneHref} class="v-link fs-s">
              Show everyone
            </a>
          )}
        </FilterForm>
      </Popover>
    </div>
  );
}
