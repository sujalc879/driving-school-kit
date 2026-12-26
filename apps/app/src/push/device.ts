import { pushChannel } from "@ds/shared/contract";
import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import type { NotificationPermissionsStatus, NotificationResponse } from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { PushDevice, PushPermission } from "./types";

const projectId: unknown =
  Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

const choiceKey = "ds.push.choice";

/** Load the module only where it works. In Expo Go on Android it warns and then throws. */
async function open() {
  const notifications = await import("expo-notifications");
  // Android 13 asks for permission only after the app has a channel.
  if (Platform.OS === "android")
    await notifications.setNotificationChannelAsync(pushChannel, {
      name: "School updates",
      importance: notifications.AndroidImportance.HIGH,
    });
  return notifications;
}
type Notifications = Awaited<ReturnType<typeof open>>;

function permissionFrom(
  { granted, canAskAgain, ios }: NotificationPermissionsStatus,
  { IosAuthorizationStatus }: Notifications,
): PushPermission {
  // Quiet delivery on iOS counts, although the main answer says no.
  if (granted || ios?.status === IosAuthorizationStatus.PROVISIONAL) return "granted";
  return canAskAgain ? "askable" : "blocked";
}

export const pushDevice: PushDevice = {
  supported: !isRunningInExpoGo() && typeof projectId === "string",
  readChoice: () => SecureStore.getItemAsync(choiceKey),
  saveChoice: (choice) =>
    choice ? SecureStore.setItemAsync(choiceKey, choice) : SecureStore.deleteItemAsync(choiceKey),
  async permission() {
    const notifications = await open();
    return permissionFrom(await notifications.getPermissionsAsync(), notifications);
  },
  async ask() {
    const notifications = await open();
    const answer = await notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
    return permissionFrom(answer, notifications);
  },
  async token() {
    const { getExpoPushTokenAsync } = await open();
    return (await getExpoPushTokenAsync({ projectId: String(projectId) })).data;
  },
  async listen({ received, opened, renewed }) {
    const notifications = await open();
    notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    // The tap that started the app can arrive twice, here and through the listener.
    let last: string | undefined;
    const tap = ({ notification: { request } }: NotificationResponse) => {
      notifications.clearLastNotificationResponse();
      if (request.identifier === last) return;
      last = request.identifier;
      opened(request.content.data);
    };
    const subscriptions = [
      notifications.addNotificationReceivedListener(received),
      notifications.addNotificationResponseReceivedListener(tap),
      notifications.addPushTokenListener(renewed),
    ];
    const first = notifications.getLastNotificationResponse();
    if (first) tap(first);
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  },
};
