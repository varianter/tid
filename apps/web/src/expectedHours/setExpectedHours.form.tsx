import { Fieldset, Form, FormError, FormPage, fieldErrorAttributes, Label, Radio } from "@tid/ui";
import { z } from "zod";
import type { FormState } from "../framework/formAction";

const choices = {
  fullDays: "A full day each workday",
  none: "No expected hours",
} as const;

export const setExpectedHoursForm = z.object({
  expectedHours: z.enum(["fullDays", "none"], { error: "Choose what they're expected to work" }),
});

export function SetExpectedHoursFormPage({
  consultant,
  cancel,
  form,
}: {
  consultant: { name: string; fullDaysExpected: boolean };
  cancel: string;
  form: FormState<typeof setExpectedHoursForm>;
}) {
  const chosen = form.values?.expectedHours ?? (consultant.fullDaysExpected ? "fullDays" : "none");
  const { fieldErrors } = form;
  return (
    <FormPage
      title={`Expected hours for ${consultant.name}`}
      layer="tooltip"
      width={3}
    >
      <Form cancel={cancel} submit="Save" state={form}>
        <Fieldset class="gap-2xs">
          <Fieldset.Legend class="v-form-label">Expected to work</Fieldset.Legend>
          {Object.entries(choices).map(([value, label]) => (
            <Label class="stack-h items-center gap-2xs">
              <Radio
                name="expectedHours"
                value={value}
                checked={value === chosen}
                required
                {...fieldErrorAttributes("expectedHours", fieldErrors.expectedHours)}
              />
              {label}
            </Label>
          ))}
          {fieldErrors.expectedHours && (
            <FormError id="expectedHours-error" errors={fieldErrors.expectedHours} />
          )}
        </Fieldset>
      </Form>
    </FormPage>
  );
}
