import { createSchoolSchema } from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useCreateSchool } from "../api/hooks/schools";
import { Button, Field, Notice, styles, useAction } from "../ui/forms";
import { PlanStatusField } from "./plan-fields";

export function CreateSchool({
  done,
  cancel,
}: {
  done: (name: string) => void;
  cancel: () => void;
}) {
  const create = useCreateSchool();
  const action = useAction();
  const { handleSubmit, control } = useForm({
    resolver: zodResolver(createSchoolSchema),
    defaultValues: {
      name: "",
      receiptPrefix: "",
      planStatus: "trial",
      expiryDate: null,
      owner: { name: "", temporaryPassword: "" },
    },
  });
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>New school</Text>
      <Field name="name" label="School name" control={control} autoCapitalize="words" />
      <Field
        name="receiptPrefix"
        label="Receipt prefix"
        control={control}
        autoCapitalize="characters"
      />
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
      <Text style={styles.heading}>Owner login</Text>
      <Field name="owner.name" label="Owner name" control={control} autoCapitalize="words" />
      <Field
        name="owner.email"
        label="Owner email"
        control={control}
        optional
        keyboardType="email-address"
      />
      <Field
        name="owner.phone"
        label="Owner phone"
        control={control}
        optional
        keyboardType="phone-pad"
      />
      <Field
        name="owner.temporaryPassword"
        label="Temporary password (at least 12 characters)"
        control={control}
        autoComplete="new-password"
        secureTextEntry
      />
      <Notice message={action.error} />
      <Button
        label="Create school and owner"
        disabled={action.pending}
        onPress={handleSubmit((body) =>
          action.run(async () => {
            const { school } = await create.mutateAsync(body);
            done(school.name);
          }),
        )}
      />
      <Button label="Cancel" secondary disabled={action.pending} onPress={cancel} />
    </View>
  );
}
