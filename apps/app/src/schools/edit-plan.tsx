import { type SchoolSummary, updateSchoolSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { View } from "react-native";
import { useUpdateSchool } from "../api/hooks/schools";
import { Button, Field, Notice, styles, useAction } from "../ui/forms";
import { PlanStatusField } from "./plan-fields";

export function EditPlan({ school, close }: { school: SchoolSummary; close: () => void }) {
  const update = useUpdateSchool(school.id);
  const action = useAction();
  const {
    handleSubmit,
    control,
    formState: { isDirty, dirtyFields },
  } = useForm({
    resolver: zodResolver(updateSchoolSchema),
    defaultValues: {
      planStatus: school.planStatus,
      expiryDate: school.expiryDate,
    },
  });
  return (
    <View style={styles.field}>
      <Controller
        control={control}
        name="planStatus"
        render={({ field }) => <PlanStatusField value={field.value} onChange={field.onChange} />}
      />
      <Field
        name="expiryDate"
        label="Last usable day (YYYY-MM-DD, optional)"
        control={control}
        nullable
        placeholder="YYYY-MM-DD"
      />
      <Notice message={action.error} />
      <Button
        label="Save plan"
        disabled={!isDirty || action.pending}
        onPress={handleSubmit((body) =>
          action.run(async () => {
            // Omit an unchanged status: extending an expired school alone reactivates it.
            await update.mutateAsync({
              ...(dirtyFields.planStatus ? { planStatus: body.planStatus } : {}),
              ...(dirtyFields.expiryDate ? { expiryDate: body.expiryDate } : {}),
            });
            close();
          }),
        )}
      />
      <Button label="Cancel" secondary disabled={action.pending} onPress={close} />
    </View>
  );
}
