import { Checkbox, DataGrid, Form, FormError, FormField, FormPage } from "@tid/ui";
import { z } from "zod";
import type { FormState } from "../framework/formAction";
import { checkboxArray } from "../framework/formValues";

export const consultantFilterForm = z.object({
  name: z.string().trim().min(1, "Enter a name").max(100, "At most 100 characters"),
  userId: z.preprocess(
    checkboxArray,
    z.array(z.coerce.number().int()).min(1, "Choose at least one consultant"),
  ),
});

export const nameTaken = { fieldErrors: { name: ["You already have a filter by this name"] } };

export const notAConsultant = {
  fieldErrors: { userId: ["Someone you chose isn't in the organization. Choose again."] },
};

type Candidate = { id: number; name: string; orgName: string; chosen: boolean };

type ConsultantFilterFormPageProps = {
  /** The filter being edited, or none for a new one. */
  filter?: { name: string };
  /** The organization choice the filter is for, like "Oslo". */
  organizationName: string;
  /** Sorted by organization, so they group. */
  candidates: Candidate[];
  returnTo: string;
  form: FormState<typeof consultantFilterForm>;
};

/** Creates a consultant filter, or changes `filter` when given. */
export function ConsultantFilterFormPage({
  filter,
  organizationName,
  candidates,
  returnTo,
  form,
}: ConsultantFilterFormPageProps) {
  const { values, fieldErrors } = form;
  const organizations = [...Map.groupBy(candidates, (candidate) => candidate.orgName)];
  return (
    <FormPage
      title={filter ? `Edit ${filter.name}` : "New consultant filter"}
      description={`Narrows the report for ${organizationName} to the consultants you choose. Only you see it.`}
    >
      <Form state={form} submit={filter ? "Save changes" : "Create filter"} cancel={returnTo}>
        <FormField
          name="name"
          label="Name"
          value={values?.name ?? filter?.name}
          errors={fieldErrors.name}
          required
        />
        <div class="w-full">
          {fieldErrors.userId && <FormError id="userId-error" errors={fieldErrors.userId} />}
          <DataGrid columns={[{ kind: "fit" }, { label: "Consultant" }]}>
            {organizations.map(([orgName, people]) => (
              <>
                {organizations.length > 1 && <DataGrid.Group>{orgName}</DataGrid.Group>}
                {people.map((person) => (
                  <DataGrid.Row for={`person-${person.id}`}>
                    <Checkbox
                      id={`person-${person.id}`}
                      name="userId"
                      value={String(person.id)}
                      checked={person.chosen}
                    />
                    <DataGrid.Title>{person.name}</DataGrid.Title>
                  </DataGrid.Row>
                ))}
              </>
            ))}
          </DataGrid>
        </div>
      </Form>
    </FormPage>
  );
}
