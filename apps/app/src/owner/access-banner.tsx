import { formatDate } from "@ds/shared";
import { type SchoolAccess, schoolAccessSchema } from "@ds/shared/contract";
import { StyleSheet, Text, View } from "react-native";
import { useOwner } from "../api/hooks/owner";
import { styles } from "../ui/forms";

/** What happened, what still works and what to do. Never rely on color alone. */
export function accessText(
  { reason, lastUsableDate }: SchoolAccess,
  contact = process.env.EXPO_PUBLIC_SUPPORT_CONTACT,
) {
  // A support view is always read-only. That alone says nothing about the school's plan.
  if (!reason) return null;
  const suspended = reason === "suspended";
  const title = suspended
    ? "Your school is suspended"
    : lastUsableDate
      ? `Your plan ended on ${formatDate(lastUsableDate)}`
      : "Your plan has ended";
  const next = suspended ? "Contact us" : "Contact us to renew";
  return {
    title,
    body: `You can still view and export everything, but you can't make changes. ${next}${contact ? `: ${contact}` : ""}.`,
  };
}

/** Shown at the top of every owner screen while the school is read-only. */
export function AccessBanner() {
  const { data } = useOwner("access", schoolAccessSchema);
  const text = data && accessText(data);
  if (!text) return null;
  return (
    <View accessibilityRole="alert" style={look.banner}>
      <Text style={styles.label}>{text.title}</Text>
      <Text style={styles.text}>{text.body}</Text>
    </View>
  );
}
const look = StyleSheet.create({
  banner: {
    padding: 16,
    gap: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 6,
    borderColor: "#992a20",
    backgroundColor: "#fdf1ef",
  },
});
