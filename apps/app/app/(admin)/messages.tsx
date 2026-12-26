import type { AdminMessage, MessageFilter } from "@ds/shared/contract";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { messageFilters, when } from "../../src/admin/labels";
import { AdminPage, SchoolFilter, useSchoolFilter } from "../../src/admin/page";
import { useAdminMessages } from "../../src/api/hooks/admin";
import { Choices, More, State, ui } from "../../src/owner/ui";
import { messageText, templateLabel } from "../../src/owner/whatsapp/labels";
import { Button, styles } from "../../src/ui/forms";

function Row({ message, filtered }: { message: AdminMessage; filtered: boolean }) {
  const router = useRouter();
  const { schoolId: id, attempt } = message;
  return (
    <View style={styles.card}>
      <Text style={styles.label}>
        {message.schoolName} · {templateLabel[message.template]}
      </Text>
      <Text style={ui.muted}>
        {when(message.createdAt)}
        {attempt && attempt > 1 ? ` · attempt ${attempt}` : ""}
      </Text>
      <Text style={styles.text}>{messageText(message)}</Text>
      {!filtered && (
        <View style={styles.row}>
          <Button
            secondary
            label="Open school"
            onPress={() => router.push({ pathname: "/(admin)/schools/[id]", params: { id } })}
          />
        </View>
      )}
    </View>
  );
}

export default function Messages() {
  const schoolId = useSchoolFilter();
  const [show, setShow] = useState<MessageFilter>();
  const rows = useAdminMessages({ schoolId, show });
  return (
    <AdminPage title="Messages">
      <SchoolFilter schoolId={schoolId} path="messages" />
      <Choices
        label="Show"
        all="All"
        options={messageFilters}
        selected={show ?? ""}
        change={(id) => setShow(messageFilters.find((filter) => filter.id === id)?.id)}
      />
      <Text style={ui.muted}>
        This log leaves out the student, the number and the text. Open the school to see them.
      </Text>
      <State query={rows} empty="No messages here." />
      {rows.data?.map((message) => (
        <Row key={message.id} message={message} filtered={!!schoolId} />
      ))}
      <More query={rows} label="messages" />
      <Button
        secondary
        label="Refresh"
        disabled={rows.isFetching}
        onPress={() => void rows.refetch()}
      />
    </AdminPage>
  );
}
