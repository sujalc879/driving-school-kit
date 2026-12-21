import { formatDate, formatTime, istDate } from "@ds/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import { useAttention } from "../api/hooks/trainer";
import { ChangeForm } from "../trainer/change-form";
import { Button, styles } from "../ui/forms";
import { More, State } from "./ui";

export function Attention({ readOnly }: { readOnly: boolean }) {
  const rows = useAttention();
  const [edit, setEdit] = useState<{ id: string; mode: "move" | "cancel" }>();
  return (
    <>
      <Text style={styles.heading}>Needs attention</Text>
      <State query={rows} empty="No scheduling clashes." />
      {!rows.error &&
        rows.data?.map((item) => (
          <View
            key={item.sessionId}
            style={[styles.card, { borderLeftColor: "#a64416", borderLeftWidth: 5 }]}
          >
            <Text style={styles.label}>Clash · {item.trainerName}</Text>
            {edit?.id === item.sessionId && !readOnly ? (
              <ChangeForm
                key={item.startsAt}
                item={item}
                initial={edit.mode}
                attention
                close={() => setEdit(undefined)}
              />
            ) : (
              <>
                <Text style={styles.heading}>{item.name}</Text>
                <Text style={styles.text}>
                  {formatDate(istDate(new Date(item.startsAt)))} · {formatTime(item.startsAt)}
                </Text>
                <View style={styles.row}>
                  <Button
                    label="Move"
                    disabled={readOnly}
                    onPress={() => setEdit({ id: item.sessionId, mode: "move" })}
                  />
                  <Button
                    label="Cancel"
                    disabled={readOnly}
                    secondary
                    onPress={() => setEdit({ id: item.sessionId, mode: "cancel" })}
                  />
                </View>
              </>
            )}
          </View>
        ))}
      <More query={rows} label="clashes" />
    </>
  );
}
