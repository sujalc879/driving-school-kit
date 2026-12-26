import { Text, View } from "react-native";
import { AdminPage } from "../../src/admin/page";
import { useTemplates } from "../../src/api/hooks/admin";
import { State, ui } from "../../src/owner/ui";
import { templateLabel, templateText } from "../../src/owner/whatsapp/labels";
import { Button, styles } from "../../src/ui/forms";

export default function Templates() {
  const templates = useTemplates();
  return (
    <AdminPage title="Templates">
      <Text style={styles.text}>
        Every school gets these five messages. The wording is part of the app. A change needs a new
        version and Meta's approval.
      </Text>
      <State query={templates} />
      {templates.data?.items.map((item) => {
        const { approved, pending, rejected, paused, disabled } = item.counts;
        return (
          <View key={item.name} style={styles.card}>
            <Text style={styles.heading}>{templateLabel[item.name]}</Text>
            <Text style={ui.muted}>
              {item.name} · version {item.version} · {item.language}
              {item.hasReceipt ? " · with the receipt PDF" : ""}
            </Text>
            <Text style={styles.text}>{item.text}</Text>
            <Text style={styles.label}>
              Approved in {approved} · waiting in {pending} · refused or stopped in{" "}
              {rejected + paused + disabled}
            </Text>
            {item.open.map((school) => (
              <Text key={school.schoolId} style={styles.text}>
                {school.schoolName} ·{" "}
                {templateText({ ...item, status: school.status, reason: school.reason })}
              </Text>
            ))}
          </View>
        );
      })}
      <Button
        secondary
        label="Refresh"
        disabled={templates.isFetching}
        onPress={() => void templates.refetch()}
      />
    </AdminPage>
  );
}
