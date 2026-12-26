import type { StudentProgress } from "@ds/shared/contract";
import { Link, useRouter } from "expo-router";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { Button, Notice, styles, useAction } from "../ui/forms";

export const look = StyleSheet.create({
  split: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  line: { gap: 8 },
  tracker: { height: 9, borderRadius: 6, backgroundColor: "#dbe5df", overflow: "hidden" },
  fill: { height: 9, borderRadius: 6, backgroundColor: "#14624d" },
  active: { borderLeftColor: "#14624d", borderLeftWidth: 5 },
  finished: { backgroundColor: "#ebeeec", borderColor: "#d0d6d3" },
  name: { minHeight: 48, justifyContent: "center", gap: 5 },
  status: {
    alignSelf: "flex-start",
    backgroundColor: "#dceee5",
    borderRadius: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  now: { backgroundColor: "#e0f3e8", borderColor: "#14624d", borderWidth: 2 },
  bar: {
    backgroundColor: "#123f35",
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: "center",
  },
  light: { color: "white", fontSize: 17, fontWeight: "600" },
});
export function Progress({ student: s }: { student: StudentProgress }) {
  return (
    <View style={look.line}>
      <Text style={styles.label}>
        Lesson {s.done} of {s.total}
      </Text>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Lessons completed"
        accessibilityValue={{ min: 0, max: s.total, now: s.done }}
        style={look.tracker}
      >
        <View style={[look.fill, { width: `${(100 * s.done) / s.total}%` }]} />
      </View>
    </View>
  );
}
export function Call({ phone }: { phone: string }) {
  const action = useAction();
  const href = `tel:${phone}` as const;
  return Platform.OS === "web" ? (
    <Link
      href={href}
      style={[
        styles.label,
        styles.secondary,
        { padding: 14, minHeight: 48, borderRadius: 8, textDecorationLine: "underline" },
      ]}
    >
      <Text>Call {phone}</Text>
    </Link>
  ) : (
    <>
      <Button
        secondary
        label="Call"
        disabled={action.pending}
        onPress={() => action.run(() => Linking.openURL(href))}
      />
      <Notice message={action.error} />
    </>
  );
}
const readOnly = "This school is read-only";
/** The owner reads the reason in the banner above. A trainer learns only what it means for them. */
export function ReadOnlyNotice({ owner = false }: { owner?: boolean }) {
  const meaning =
    "You can see your classes, but you can't record lessons or changes. Ask the school owner.";
  return <Notice message={owner ? readOnly : `${readOnly}. ${meaning}`} />;
}
export function Back({ owner = false }: { owner?: boolean }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <Button
        secondary
        label="‹ Back"
        onPress={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(owner ? "/(owner)/home" : "/(trainer)/today")
        }
      />
    </View>
  );
}
