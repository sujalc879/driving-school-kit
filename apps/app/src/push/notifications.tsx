import { Linking, Text, View } from "react-native";
import { errorMessage } from "../api/client";
import { Button, Notice, styles } from "../ui/forms";
import { usePush } from "./use-push";

const purpose = {
  owner: "We can tell you when a WhatsApp message fails or something else needs you.",
  trainer: "We can tell you when a class changes or a new student joins you.",
};

/** Explain what the notifications are for before the phone asks its own question. */
export function NotificationCard() {
  const { role, state, action, turnOn, later } = usePush();
  if (!role || !state?.offer) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Get notified on this phone</Text>
      <Text style={styles.text}>{purpose[role]} You can turn this off at any time.</Text>
      <Notice message={action.error} />
      <Button label="Turn on notifications" disabled={action.pending} onPress={turnOn} />
      <Button secondary label="Not now" disabled={action.pending} onPress={later} />
    </View>
  );
}

const explanation = {
  on: "On.",
  off: "Off.",
  blocked: "Blocked in this phone's settings. Allow notifications there first.",
  unsupported: "This version of the app can't receive notifications.",
};

/** The switch for this phone. */
export function NotificationSetting() {
  const { role, state, error, refresh, action, turnOn, turnOff } = usePush();
  if (!role) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Notifications on this phone</Text>
      {state && (
        <Text style={styles.text}>
          {explanation[state.status]} {state.status === "off" && purpose[role]}
        </Text>
      )}
      <Notice message={action.error || (error && errorMessage(error))} />
      {!state && error && <Button secondary label="Try again" onPress={() => void refresh()} />}
      {state?.status === "off" && (
        <Button label="Turn on notifications" disabled={action.pending} onPress={turnOn} />
      )}
      {state?.status === "on" && (
        <Button
          secondary
          label="Turn off notifications"
          disabled={action.pending}
          onPress={turnOff}
        />
      )}
      {state?.status === "blocked" && (
        <Button secondary label="Open phone settings" onPress={() => void Linking.openSettings()} />
      )}
    </View>
  );
}
