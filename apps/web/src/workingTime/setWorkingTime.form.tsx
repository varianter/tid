import { workingTime } from "@tid/db/schema";
import { Fieldset, Form, FormError, FormPage, fieldErrorAttributes, Label, Radio } from "@tid/ui";
import { z } from "zod";
import type { WorkingTime } from "../domain/expectedHours/expectedHours";
import type { FormState } from "../framework/formAction";

const choices: Record<WorkingTime, string> = {
  full_time: "Full time",
  as_needed: "As needed, with no expected hours",
};

export const setWorkingTimeForm = z.object({
  workingTime: z.enum(workingTime.enumValues, { error: "Choose their working time" }),
});

export function SetWorkingTimeFormPage({
  consultant,
  cancel,
  form,
}: {
  consultant: { name: string; workingTime: WorkingTime };
  cancel: string;
  form: FormState<typeof setWorkingTimeForm>;
}) {
  const chosen = form.values?.workingTime ?? consultant.workingTime;
  const { fieldErrors } = form;
  return (
    <FormPage title={`Working time for ${consultant.name}`} layer="tooltip" width={3}>
      <Form cancel={cancel} submit="Save" state={form}>
        <Fieldset class="gap-2xs">
          <Fieldset.Legend class="v-form-label">Working time</Fieldset.Legend>
          {Object.entries(choices).map(([value, label]) => (
            <Label class="stack-h items-center gap-2xs">
              <Radio
                name="workingTime"
                value={value}
                checked={value === chosen}
                required
                {...fieldErrorAttributes("workingTime", fieldErrors.workingTime)}
              />
              {label}
            </Label>
          ))}
          {fieldErrors.workingTime && (
            <FormError id="workingTime-error" errors={fieldErrors.workingTime} />
          )}
        </Fieldset>
      </Form>
    </FormPage>
  );
}
