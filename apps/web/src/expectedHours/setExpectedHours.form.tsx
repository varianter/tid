import { formatMonth } from "@tid/calendar/dateDisplay";
import { formatHours, formatTotalHours, parseHours } from "@tid/elements/hours";
import {
  Field,
  Fieldset,
  Form,
  FormError,
  FormField,
  FormPage,
  fieldErrorAttributes,
  Label,
  Radio,
  Select,
} from "@tid/ui";
import { z } from "zod";
import { type FixedMonthlyHours, fixedMinutesIn } from "../domain/capacity/capacity";
import { monthParam } from "../framework/calendarParams";
import type { FormState } from "../framework/formAction";

const hoursInAMonth = 31 * 24;

export const setExpectedHoursForm = z.object({
  expectedHours: z.enum(["calendar", "fixed"], { error: "Choose what they're expected to work" }),
  // As minutes. Blank is 0, which the command reads as missing for fixed hours.
  hours: z
    .string()
    .default("")
    .transform(parseHours)
    .pipe(
      z
        .number({ error: "Enter hours, like 40 or 37,5" })
        .max(hoursInAMonth * 60, `A month has at most ${hoursInAMonth} hours`),
    ),
  fromMonth: monthParam,
});

type SetExpectedHoursFormPageProps = {
  consultant: { name: string; fullDayMinutes: number };
  fixedHours: FixedMonthlyHours[];
  thisMonth: Temporal.PlainYearMonth;
  cancel: string;
  form: FormState<typeof setExpectedHoursForm>;
};

const choices = {
  calendar: "A full day each workday",
  fixed: "A fixed number of hours a month",
} as const;

/** The months a manager may pick from: a few back, for a month not closed yet, and a year ahead. */
const monthsAround = (thisMonth: Temporal.PlainYearMonth) =>
  Array.from({ length: 16 }, (_, index) => thisMonth.add({ months: index - 3 }));

export function SetExpectedHoursFormPage({
  consultant,
  fixedHours,
  thisMonth,
  cancel,
  form,
}: SetExpectedHoursFormPageProps) {
  const current = fixedMinutesIn(fixedHours, thisMonth);
  const describe = (minutes: number | null) =>
    minutes === null
      ? `${formatTotalHours(consultant.fullDayMinutes)} each workday`
      : `${formatTotalHours(minutes)} a month`;
  const upcoming = fixedHours
    .filter((fixed) => Temporal.PlainYearMonth.compare(fixed.fromMonth, thisMonth) > 0)
    .sort((a, b) => Temporal.PlainYearMonth.compare(a.fromMonth, b.fromMonth));
  const chosen = form.values?.expectedHours ?? (current === null ? "calendar" : "fixed");
  const { fieldErrors } = form;
  return (
    <FormPage
      title={`Expected hours for ${consultant.name}`}
      description={`Now ${describe(current)}.`}
      layer="tooltip"
      width={3}
    >
      {upcoming.length > 0 && (
        <ul class="stack-v gap-3xs">
          {upcoming.map((fixed) => (
            <li>
              From {formatMonth(fixed.fromMonth)}: {describe(fixed.minutes)}
            </li>
          ))}
        </ul>
      )}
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
        <FormField
          name="hours"
          label="Hours a month, when fixed"
          inputmode="decimal"
          value={form.values?.hours ?? (current === null ? "" : formatHours(current))}
          errors={fieldErrors.hours}
        />
        <Field name="fromMonth" label="From" errors={fieldErrors.fromMonth}>
          <Select
            id="fromMonth"
            name="fromMonth"
            required
            selected={form.values?.fromMonth ?? thisMonth.toString()}
            options={monthsAround(thisMonth).map((month) => ({
              value: month.toString(),
              label: formatMonth(month),
            }))}
            {...fieldErrorAttributes("fromMonth", fieldErrors.fromMonth)}
          />
        </Field>
      </Form>
    </FormPage>
  );
}
