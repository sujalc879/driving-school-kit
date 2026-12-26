import { formatDate, formatTime } from "@ds/shared";
import type { ClassCard } from "@ds/shared/contract";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useClassActions } from "../../src/api/hooks/class-actions";
import { useToday } from "../../src/api/hooks/trainer";
import { AccountActions } from "../../src/auth/account-actions";
import { More, State } from "../../src/owner/ui";
import { NotificationCard, NotificationSetting } from "../../src/push";
import { Call, look, Progress } from "../../src/trainer/common";
import { Button, Notice, Page, styles } from "../../src/ui/forms";

function Appointment({ item, readOnly }: { item: ClassCard; readOnly: boolean }) {
  const router = useRouter();
  const action = useClassActions();
  const scheduled = item.status === "scheduled";
  const open = () =>
    router.push({
      pathname: "/(trainer)/checklist/[enrollmentId]",
      params: { enrollmentId: item.enrollmentId, sessionId: item.sessionId },
    });
  return (
    <View style={[styles.card, scheduled ? look.active : look.finished]}>
      <View style={look.split}>
        <Text style={styles.heading}>
          {formatTime(item.startsAt)} – {formatTime(item.endsAt)}
        </Text>
        <View style={[look.status, !scheduled && { backgroundColor: "#dce1df" }]}>
          <Text style={styles.label}>
            {scheduled ? "Scheduled" : item.status === "absent" ? "Absent" : "Completed"}
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.name}'s checklist`}
        style={look.name}
        onPress={open}
      >
        <Text style={styles.heading}>{item.name} ›</Text>
        <Progress student={item} />
      </Pressable>
      <View style={styles.row}>
        {scheduled && (
          <Button label="Tick lesson" disabled={readOnly || action.blocked} onPress={open} />
        )}
        {scheduled && (
          <Button
            label="Absent"
            secondary
            disabled={readOnly || action.blocked}
            onPress={() => action.run(() => action.absent(item.sessionId, item.startsAt))}
          />
        )}
        <Call phone={item.phone} />
      </View>
      <Notice message={action.error} />
    </View>
  );
}

export default function Today() {
  const rows = useToday();
  const router = useRouter();
  return (
    <Page title="Today">
      <View style={look.split}>
        <Text style={styles.heading}>{rows.first && formatDate(rows.first.day)}</Text>
        <Button
          secondary
          label="My students ›"
          onPress={() => router.push("/(trainer)/my-students")}
        />
      </View>
      {rows.first?.readOnly && <Notice message="This school is read-only" />}
      <NotificationCard />
      <State query={rows} empty="No classes today." />
      {!rows.error &&
        rows.data?.map((item) => (
          <Appointment key={item.sessionId} item={item} readOnly={rows.first?.readOnly ?? true} />
        ))}
      <More query={rows} label="classes" />
      <Button
        secondary
        label="Refresh classes"
        disabled={rows.isFetching}
        onPress={() => void rows.refetch()}
      />
      <NotificationSetting />
      <AccountActions />
    </Page>
  );
}
