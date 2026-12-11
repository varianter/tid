import { Form, FormPage } from "@tid/ui";
import { z } from "zod";
import type { FormState } from "../framework/formAction";

// Confirming takes no fields; the filter comes from the URL.
export const deleteConsultantFilterForm = z.object({});

export function DeleteConsultantFilterFormPage({
  filter,
  returnTo,
  form,
}: {
  filter: { name: string };
  returnTo: string;
  form: FormState<typeof deleteConsultantFilterForm>;
}) {
  return (
    <FormPage title={`Delete ${filter.name}`} layer="dialog">
      <Form state={form} submit="Delete filter" cancel={returnTo}>
        <p>The report goes back to showing all consultants. Nobody else is affected.</p>
      </Form>
    </FormPage>
  );
}
