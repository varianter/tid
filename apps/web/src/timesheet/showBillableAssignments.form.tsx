import { Button, Checkbox, Label } from "@tid/ui";
import { billableAssignmentsActionOf } from "./timesheet.url";

/** Submits on change and returns to the same month, so it reads like the filters beside it. */
export function ShowBillableAssignmentsForm({
  month,
  timesheetPath,
  search,
  shown,
}: {
  month: Temporal.PlainYearMonth;
  timesheetPath: string;
  search: string;
  shown: boolean;
}) {
  return (
    <auto-submit>
      <form
        method="post"
        action={billableAssignmentsActionOf(timesheetPath, month, search)}
        class="stack-v flex-nowrap gap-3xs"
      >
        <Label for="billable-assignments" class="stack-h items-center gap-2xs">
          <Checkbox id="billable-assignments" name="hide" value="on" checked={!shown} />
          I’ll add tasks myself
        </Label>
        <noscript>
          <Button type="submit" data-size="small">
            Save
          </Button>
        </noscript>
      </form>
    </auto-submit>
  );
}
