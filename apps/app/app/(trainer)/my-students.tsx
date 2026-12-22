import { formatSlot } from "@ds/shared";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useStudents } from "../../src/api/hooks/trainer";
import { More, State } from "../../src/owner/ui";
import { Back, look, Progress } from "../../src/trainer/common";
import { Page, styles } from "../../src/ui/forms";

export default function MyStudents() {
  const rows = useStudents();
  const router = useRouter();
  return (
    <Page title="My students" before={<Back />}>
      <State query={rows} empty="No active students." />
      {!rows.error &&
        rows.data?.map((item) => (
          <Pressable
            key={item.enrollmentId}
            style={styles.card}
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: "/(trainer)/checklist/[enrollmentId]",
                params: { enrollmentId: item.enrollmentId },
              })
            }
          >
            <View style={look.split}>
              <Text style={styles.heading}>{item.name} ›</Text>
              <Text style={styles.label}>{formatSlot(item.slotStart)} daily</Text>
            </View>
            <Progress student={item} />
          </Pressable>
        ))}
      <More query={rows} label="students" />
    </Page>
  );
}
