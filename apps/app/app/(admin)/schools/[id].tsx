import { ownerIdSchema, type SchoolDetail } from "@ds/shared/contract";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { when } from "../../../src/admin/labels";
import { AdminPage } from "../../../src/admin/page";
import { StartSupport } from "../../../src/admin/support";
import { useSchoolDetail } from "../../../src/api/hooks/admin";
import { State, ui } from "../../../src/owner/ui";
import {
  checklist,
  connectionLabel,
  connectionText,
  templateText,
} from "../../../src/owner/whatsapp/labels";
import { EditPlan } from "../../../src/schools/edit-plan";
import { planText } from "../../../src/schools/plan-text";
import { Button, Notice, styles } from "../../../src/ui/forms";

function Usage({ usage: u }: { usage: SchoolDetail["usage"] }) {
  const { sent, failed, skipped } = u.messages;
  const tiles = [
    ["Active trainers", u.trainers],
    ["Current students", u.students],
    ["Active enrollments", u.activeEnrollments],
    ["Lessons, 30 days", u.lessons],
    ["Receipts, 30 days", u.receipts],
    ["Messages, 30 days", `${sent} sent · ${failed} failed · ${skipped} not sent`],
    ["Phones with notifications", `Owner ${u.phones.owner} · Trainers ${u.phones.trainers}`],
    ["Failed pushes, 7 days", u.failedPushes],
    ["Last activity", u.lastActiveAt ? when(u.lastActiveAt) : "Never"],
  ] as const;
  return (
    <View style={ui.wrap}>
      {tiles.map(([label, value]) => (
        <View key={label} style={ui.tile}>
          <Text style={ui.muted}>{label}</Text>
          <Text style={typeof value === "number" ? ui.total : styles.label}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

function Whatsapp({ state }: { state: SchoolDetail["whatsapp"] }) {
  const connected = !!state.displayPhone;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>WhatsApp · {connectionLabel[state.status]}</Text>
      {state.driver === "fake" && <Text style={ui.muted}>Simulation</Text>}
      {state.reason && <Text style={styles.text}>{connectionText(state)}</Text>}
      {connected && (
        <>
          <Text style={styles.text}>
            {state.displayName} · {state.displayPhone} · Quality{" "}
            {state.quality?.toLowerCase() ?? "not rated yet"}
          </Text>
          {checklist(state).map(({ label, done, text }) => (
            <Text key={label} style={styles.text}>
              {done ? "✓ Done" : "• To do"} · {label} · {text}
            </Text>
          ))}
          {state.templates.map((template) => (
            <Text key={template.name} style={ui.muted}>
              {templateText(template)}
            </Text>
          ))}
          {state.lastCheckedAt && <Text style={ui.muted}>Checked {when(state.lastCheckedAt)}</Text>}
        </>
      )}
    </View>
  );
}

function Detail({ id }: { id: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const detail = useSchoolDetail(id);
  const { data } = detail;
  if (!data) return <State query={detail} />;
  const open = (path: "messages" | "audit") =>
    router.push({ pathname: `/(admin)/${path}`, params: { schoolId: id } });
  return (
    <>
      <Text style={styles.text}>{planText(data.school)}</Text>
      {editing ? (
        <EditPlan school={data.school} close={() => setEditing(false)} />
      ) : (
        <View style={styles.row}>
          <Button secondary label="Edit plan" onPress={() => setEditing(true)} />
          <Button secondary label="Messages of this school" onPress={() => open("messages")} />
          <Button secondary label="Audit log of this school" onPress={() => open("audit")} />
          <Button
            secondary
            label="Refresh"
            disabled={detail.isFetching}
            onPress={() => void detail.refetch()}
          />
        </View>
      )}
      <Usage usage={data.usage} />
      <Whatsapp state={data.whatsapp} />
      <StartSupport schoolId={id} />
    </>
  );
}

export default function School() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const valid = ownerIdSchema.safeParse({ id }).success;
  const { data } = useSchoolDetail(valid ? id : undefined);
  return (
    <AdminPage title={data?.school.name ?? "School"}>
      {valid ? <Detail key={id} id={id} /> : <Notice message="This school does not exist" />}
    </AdminPage>
  );
}
