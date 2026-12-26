import { formatDate } from "@ds/shared";
import {
  createHolidaySchema,
  holidaySchema,
  holidaysSchema,
  updateHolidaySchema,
} from "@ds/shared/contract";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Text, View } from "react-native";
import { useRows, useWrite } from "../api/hooks/owner";
import { Button, Field, Notice, styles } from "../ui/forms";
import { More, State } from "./ui";
export function Holidays({ today, readOnly }: { today: string; readOnly: boolean }) {
  const rows = useRows("holidays", holidaysSchema),
    action = useWrite();
  const [edit, setEdit] = useState("");
  const { control, handleSubmit, reset } = useForm({
    resolver: zodResolver(createHolidaySchema),
    defaultValues: { date: today, reason: "" },
  });
  function clear() {
    setEdit("");
    reset({ date: today, reason: "" });
  }
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Holidays</Text>
      <State query={rows} empty="No holidays yet." />
      {rows.data?.map((h) => (
        <View key={h.id} style={{ gap: 6 }}>
          <Text style={styles.text}>
            {formatDate(h.date)} · {h.reason}
          </Text>
          <View style={styles.row}>
            <Button
              secondary
              label="Edit reason"
              disabled={readOnly}
              onPress={() => {
                setEdit(h.id);
                reset({ date: h.date, reason: h.reason });
              }}
            />
            <Button
              secondary
              label="Remove"
              disabled={action.pending || readOnly}
              onPress={() =>
                action.run(async () => {
                  await action.send("DELETE", `holidays/${h.id}`);
                  clear();
                })
              }
            />
          </View>
        </View>
      ))}
      <More query={rows} label="holidays" />
      <Field name="date" control={control} label="Date (YYYY-MM-DD)" editable={!edit} />
      <Field name="reason" control={control} label="Reason" />
      <Notice message={action.error} />
      <Button
        label={edit ? "Save reason" : "Add holiday"}
        disabled={action.pending || readOnly}
        onPress={handleSubmit((input) =>
          action.run(async () => {
            if (edit)
              await action.send(
                "PATCH",
                `holidays/${edit}`,
                updateHolidaySchema.parse({ reason: input.reason }),
                holidaySchema,
              );
            else await action.send("POST", "holidays", input, holidaySchema);
            clear();
          }),
        )}
      />
      {!!edit && <Button secondary label="Cancel" onPress={clear} />}
    </View>
  );
}
