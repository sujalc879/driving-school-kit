import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import { useMessageFailures, useWhatsapp } from "../../api/hooks/whatsapp";
import { Button, styles } from "../../ui/forms";
import { More, State, ui } from "../ui";
import { connectionLabel, connectionText } from "./labels";
import { MessageRow } from "./messages";

/** Home shows whether messages go out, and every one that needs the owner. */
export function WhatsappSummary({ readOnly }: { readOnly: boolean }) {
  const router = useRouter();
  const { data, ...query } = useWhatsapp();
  const failures = useMessageFailures(!!data?.failedCount);
  const items = data?.failedCount ? failures.data?.pages.flatMap((page) => page.items) : [];
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>WhatsApp{data ? ` · ${connectionLabel[data.status]}` : ""}</Text>
      <State query={{ ...query, data }} />
      {data?.driver === "fake" && <Text style={ui.muted}>Simulation</Text>}
      {data && data.status !== "connected" && data.reason && (
        <Text style={styles.text}>{connectionText(data)}</Text>
      )}
      {!!data?.failedCount && (
        <>
          <Text style={styles.label}>
            {data.failedCount === 1
              ? "1 message needs attention"
              : `${data.failedCount} messages need attention`}
          </Text>
          <State query={{ ...failures, data: items }} />
          {items?.map((message) => (
            <MessageRow key={message.id} message={message} readOnly={readOnly}>
              <Button
                secondary
                label="Open student"
                onPress={() =>
                  router.push({
                    pathname: "/(owner)/students/[id]",
                    params: { id: message.studentId },
                  })
                }
              />
            </MessageRow>
          ))}
          <More query={failures} label="messages" />
        </>
      )}
      <Button
        secondary
        label="WhatsApp settings"
        onPress={() => router.push("/(owner)/settings/whatsapp")}
      />
    </View>
  );
}
