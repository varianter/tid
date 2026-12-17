import { Button, Checkbox, Label } from "@tid/ui";
import { type Child, createContext, type PropsWithChildren, useContext } from "hono/jsx";
import { z } from "zod";

const InsideFiltered = createContext(false);

/** The page's query, so a filter can submit the rest of it alongside its own field. Provide it around a page with filters. */
export const PageSearch = createContext(new URLSearchParams());

export const usePageSearch = () => useContext(PageSearch);

/**
 * Filters above the part of the page they narrow. A filter that changes everything on the page,
 * like its organization, wraps all of the page's content. The period isn't a filter; it goes in
 * `Page`'s `period`.
 */
export function Filtered({ by, children }: PropsWithChildren<{ by: Child }>) {
  return (
    <InsideFiltered.Provider value={true}>
      <div class="stack-v flex-nowrap gap-m">
        <div class="stack-h wrap gap-m" data-transition="steady">
          {by}
        </div>
        {children}
      </div>
    </InsideFiltered.Provider>
  );
}

/**
 * A form that changes `field` in the page's query, keeping the rest. It submits on change, or with
 * a button labelled `submit` for a filter where several changes make one choice, like ticking a
 * few names. It belongs to a `Filtered`, so it sits with the data it narrows.
 */
export function FilterForm({
  field,
  submit,
  class: className = "stack-h flex-nowrap gap-3xs br-m p-4xs",
  children,
}: PropsWithChildren<{ field: string; submit?: string; class?: string }>) {
  if (!useContext(InsideFiltered)) throw new Error(`The ${field} filter is outside a Filtered`);
  const form = (
    <form method="get" class={className}>
      {[...usePageSearch()].map(([name, value]) =>
        name === field ? null : <input type="hidden" name={name} value={value} />,
      )}
      {children}
      {submit ? (
        <Button type="submit" data-size="small">
          {submit}
        </Button>
      ) : (
        <noscript>
          <Button type="submit" data-size="small">
            Show
          </Button>
        </noscript>
      )}
    </form>
  );
  return submit ? form : <auto-submit>{form}</auto-submit>;
}

const checked = "yes";

/**
 * `?<field>=yes` turns on a filter that is off without it. Spread `{ <field>: checkboxQuery }` into a
 * page's query, and leave it out of a link to turn the filter off.
 */
export const checkboxQuery = z
  .stringbool({ truthy: [checked], falsy: ["no"] })
  .optional()
  .catch(undefined);

export type CheckboxValue = z.output<typeof checkboxQuery>;

/** Turns `field` on and off, for a filter with only two states. */
export function FilterCheckbox({ field, label }: { field: string; label: string }) {
  return (
    <FilterForm field={field}>
      <Label for={field} class="stack-h items-center gap-2xs">
        <Checkbox
          id={field}
          name={field}
          value={checked}
          checked={usePageSearch().get(field) === checked}
        />
        {label}
      </Label>
    </FilterForm>
  );
}
