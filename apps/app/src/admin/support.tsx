import { formatTime } from "@ds/shared";
import { startSupportSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { StyleSheet, Text, View } from "react-native";
import { useStartSupport } from "../api/hooks/admin";
import { useAuth } from "../auth/context";
import { Button, Field, Notice, styles, useAction } from "../ui/forms";

/** The open support view, if an admin is looking at a school. */
export function useSupport() {
  const { state } = useAuth();
  return state.next === "signed_in" ? state.support : undefined;
}

export function StartSupport({ schoolId }: { schoolId: string }) {
  const start = useStartSupport(schoolId);
  const action = useAction();
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(startSupportSchema),
    defaultValues: { reason: "" },
  });
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Help this owner</Text>
      <Text style={styles.text}>
        See the school's own screens, including fees and phone numbers. You can't change anything.
        The view ends after 30 minutes, and your reason goes into the audit log.
      </Text>
      <Field name="reason" control={control} label="Reason" autoCapitalize="sentences" />
      <Notice message={action.error} />
      <Button
        label="Open read-only view"
        disabled={action.pending}
        // The page guards move to the school's Home, because the admin pages are closed now.
        onPress={handleSubmit((input) => action.run(() => start(input)))}
      />
    </View>
  );
}

/** Stays above every page while an admin looks at a school. */
export function SupportBar() {
  const { sessions } = useAuth();
  const support = useSupport();
  const action = useAction();
  const expiresAt = support?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    // Ask the server, because this computer's clock can be wrong. An ended view closes itself,
    // so fees and phone numbers don't stay on a screen that nobody is using.
    const check = () => void sessions.request("/v1/owner/access").catch(() => {});
    const timer = setTimeout(check, Math.max(Date.parse(expiresAt) - +now(), 0) + 1000);
    return () => clearTimeout(timer);
  }, [sessions, expiresAt]);
  if (!support) return null;
  return (
    <View accessibilityRole="alert" style={look.bar}>
      <Text style={look.text}>
        Support view · {support.schoolName} · read-only · ends {formatTime(support.expiresAt)}
      </Text>
      <Button
        secondary
        label="Leave"
        disabled={action.pending}
        onPress={() => action.run(() => sessions.leaveSupport())}
      />
    </View>
  );
}
const look = StyleSheet.create({
  bar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: "#5b2a00",
  },
  text: { color: "white", fontSize: 16, lineHeight: 23, fontWeight: "600", flexShrink: 1 },
});
