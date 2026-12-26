import {
  createTrainerSchema,
  resetTrainerSchema,
  type Trainer,
  trainerSchema,
  trainersSchema,
  updateTrainerSchema,
} from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useRows, useSettings, useWrite } from "../../../src/api/hooks/owner";
import { More, OwnerPage, State } from "../../../src/owner/ui";
import { Button, Field, Notice, styles } from "../../../src/ui/forms";

type Edit = { mode: "new" } | { mode: "reset" | "edit" | "deactivate"; trainer: Trainer };
export default function Trainers() {
  const rows = useRows("trainers", trainersSchema),
    router = useRouter();
  const [editing, setEdit] = useState<Edit | null>(null);
  const readOnly = useSettings().data?.readOnly;
  return (
    <OwnerPage title="Trainers">
      {editing ? (
        <Editor edit={editing} close={() => setEdit(null)} />
      ) : (
        <>
          <Button
            label="Add trainer"
            disabled={readOnly}
            onPress={() => setEdit({ mode: "new" })}
          />
          <State query={rows} empty="Add a trainer before admitting students." />
          {rows.data?.map((trainer) => (
            <View style={styles.card} key={trainer.id}>
              <Text style={styles.heading}>
                {trainer.name}
                {!trainer.isActive ? " · Inactive" : ""}
              </Text>
              <Text style={styles.text}>
                {trainer.phone} · {trainer.activeEnrollmentCount} active
              </Text>
              <View style={styles.row}>
                <Button
                  label="Schedule"
                  onPress={() =>
                    router.push({
                      pathname: "/(owner)/schedule",
                      params: { trainerId: trainer.id },
                    })
                  }
                />
                <Button
                  label="Edit"
                  secondary
                  disabled={readOnly}
                  onPress={() => setEdit({ mode: "edit", trainer })}
                />
                {trainer.isActive && (
                  <>
                    <Button
                      label="Reset password"
                      secondary
                      disabled={readOnly}
                      onPress={() => setEdit({ mode: "reset", trainer })}
                    />
                    <Button
                      label="Deactivate"
                      secondary
                      disabled={readOnly}
                      onPress={() => setEdit({ mode: "deactivate", trainer })}
                    />
                  </>
                )}
              </View>
            </View>
          ))}
          <More query={rows} label="trainers" />
        </>
      )}
    </OwnerPage>
  );
}
function Editor({ edit, close }: { edit: Edit; close: () => void }) {
  const trainer = edit.mode !== "new" ? edit.trainer : undefined;
  const action = useWrite();
  const schema =
    edit.mode === "new"
      ? createTrainerSchema
      : edit.mode === "edit"
        ? updateTrainerSchema
        : resetTrainerSchema;
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(schema),
    defaultValues:
      edit.mode === "edit" ? { name: trainer?.name, phone: trainer?.phone } : undefined,
  });
  const path = `trainers/${trainer?.id}`;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>{trainer?.name ?? "New trainer"}</Text>
      {edit.mode === "deactivate" ? (
        <>
          <Text style={styles.text}>
            Deactivate this trainer and sign them out on every device?
          </Text>
          <Button
            label="Confirm deactivation"
            disabled={action.pending}
            onPress={() =>
              action.run(async () => {
                await action.send("POST", `${path}/deactivate`, {});
                close();
              })
            }
          />
        </>
      ) : (
        <>
          {edit.mode !== "reset" && (
            <>
              <Field control={control} name="name" label="Trainer name" />
              <Field control={control} name="phone" label="Phone" keyboardType="phone-pad" />
            </>
          )}
          {edit.mode !== "edit" && (
            <>
              <Field
                name="temporaryPassword"
                control={control}
                label="Temporary password"
                secureTextEntry
              />
              <Text style={styles.text}>
                Use 12–128 characters. Share privately. The trainer must change it on sign-in.
              </Text>
            </>
          )}
          <Button
            label={edit.mode === "reset" ? "Reset password" : "Save trainer"}
            disabled={action.pending}
            onPress={handleSubmit((input) =>
              action.run(async () => {
                if (edit.mode === "reset")
                  await action.send("POST", `${path}/reset-password`, input);
                else
                  await action.send(
                    edit.mode === "edit" ? "PATCH" : "POST",
                    trainer ? path : "trainers",
                    input,
                    trainerSchema,
                  );
                close();
              }),
            )}
          />
        </>
      )}
      <Notice message={action.error} />
      <Button label="Cancel" secondary disabled={action.pending} onPress={close} />
    </View>
  );
}
