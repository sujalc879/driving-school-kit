import { pushChannel } from "@ds/shared/contract";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import appConfig from "../../app.json";
import * as browser from "./index";

const phone = vi.hoisted(() => ({
  expoGo: false,
  os: "android",
  extra: {} as { eas?: { projectId: string } },
  loaded: vi.fn(),
  channel: vi.fn(async () => null),
  permission: vi.fn(),
  request: vi.fn(),
  token: vi.fn(async () => ({ data: "ExponentPushToken[phone]", type: "expo" })),
  handler: vi.fn(),
  last: vi.fn(),
  clear: vi.fn(),
  removed: vi.fn(),
  listeners: {} as Record<string, (event: unknown) => void>,
  stored: new Map<string, string>(),
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => phone.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void phone.stored.set(key, value),
  deleteItemAsync: async (key: string) => void phone.stored.delete(key),
}));
vi.mock("expo", () => ({ isRunningInExpoGo: () => phone.expoGo }));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return { extra: phone.extra };
    },
    easConfig: null,
  },
}));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return phone.os;
    },
  },
}));
vi.mock("expo-notifications", () => {
  phone.loaded();
  const listen = (name: string) => (listener: (event: unknown) => void) => {
    phone.listeners[name] = listener;
    return { remove: () => phone.removed(name) };
  };
  return {
    AndroidImportance: { HIGH: 6 },
    IosAuthorizationStatus: { PROVISIONAL: 3 },
    setNotificationChannelAsync: phone.channel,
    getPermissionsAsync: phone.permission,
    requestPermissionsAsync: phone.request,
    getExpoPushTokenAsync: phone.token,
    setNotificationHandler: phone.handler,
    getLastNotificationResponse: phone.last,
    clearLastNotificationResponse: phone.clear,
    addNotificationReceivedListener: listen("received"),
    addNotificationResponseReceivedListener: listen("opened"),
    addPushTokenListener: listen("renewed"),
  };
});

/** Each case starts the app again, because the build's identity is read once. */
async function start() {
  return (await import("./device")).pushDevice;
}
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  Object.assign(phone, { expoGo: false, os: "android", extra: { eas: { projectId: "project" } } });
  phone.last.mockReturnValue(null);
});
afterEach(() => vi.resetModules());

it("offers nothing in a browser, in Expo Go or without an Expo project", async () => {
  for (const Part of [
    browser.NotificationCard,
    browser.NotificationSetting,
    browser.PushRegistration,
  ])
    expect(Part()).toBeNull();
  phone.expoGo = true;
  expect((await start()).supported).toBe(false);
  vi.resetModules();
  Object.assign(phone, { expoGo: false, extra: {} });
  expect((await start()).supported).toBe(false);
  // Loading the module in Expo Go on Android prints warnings and then throws.
  expect(phone.loaded).not.toHaveBeenCalled();
});

it("creates the channel before it asks and reads every kind of answer", async () => {
  const device = await start();
  expect(device.supported).toBe(true);
  phone.request.mockResolvedValue({ granted: true, canAskAgain: true });
  expect(await device.ask()).toBe("granted");
  expect(phone.channel).toHaveBeenCalledWith(pushChannel, {
    name: "School updates",
    importance: 6,
  });
  expect(phone.channel.mock.invocationCallOrder[0]).toBeLessThan(
    phone.request.mock.invocationCallOrder[0] ?? 0,
  );
  for (const [answer, expected] of [
    [{ granted: false, canAskAgain: true }, "askable"],
    [{ granted: false, canAskAgain: false }, "blocked"],
    [{ granted: false, canAskAgain: false, ios: { status: 3 } }, "granted"],
    [{ granted: false, canAskAgain: false, ios: { status: 1 } }, "blocked"],
  ] as const) {
    phone.permission.mockResolvedValue(answer);
    expect(await device.permission(), JSON.stringify(answer)).toBe(expected);
  }
  expect(await device.token()).toBe("ExponentPushToken[phone]");
  expect(phone.token).toHaveBeenCalledWith({ projectId: "project" });
  phone.channel.mockClear();
  phone.os = "ios";
  await device.token();
  expect(phone.channel).not.toHaveBeenCalled();
  // The server and the build name the same channel, or Android shows nothing.
  const [, options] = appConfig.expo.plugins.find((p) => p[0] === "expo-notifications") ?? [];
  expect(options).toMatchObject({ defaultChannel: pushChannel });
});

it("remembers the choice on this phone", async () => {
  const device = await start();
  expect(await device.readChoice()).toBeNull();
  await device.saveChoice("off");
  expect(await (await start()).readChoice()).toBe("off");
  await device.saveChoice(null);
  expect(await device.readChoice()).toBeNull();
  expect(phone.stored.size).toBe(0);
});

it("reports the tap that started the app once, and stops listening", async () => {
  const response = (identifier: string, kind: string) => ({
    notification: { request: { identifier, content: { data: { kind } } } },
  });
  phone.last.mockReturnValue(response("first", "new_student"));
  const on = { received: vi.fn(), opened: vi.fn(), renewed: vi.fn() };
  const stop = await (await start()).listen(on);
  phone.listeners.opened?.(response("first", "new_student"));
  expect(on.opened.mock.calls).toEqual([[{ kind: "new_student" }]]);
  phone.listeners.opened?.(response("second", "schedule_changed"));
  expect(on.opened).toHaveBeenLastCalledWith({ kind: "schedule_changed" });
  expect(phone.clear).toHaveBeenCalledTimes(3);
  phone.listeners.received?.({});
  phone.listeners.renewed?.({});
  expect(on.received).toHaveBeenCalledOnce();
  expect(on.renewed).toHaveBeenCalledOnce();
  // A push also shows while the app is open.
  const { handleNotification } = phone.handler.mock.calls[0]?.[0] ?? {};
  expect(await handleNotification()).toMatchObject({
    shouldShowBanner: true,
    shouldShowList: true,
  });
  stop();
  expect(phone.removed.mock.calls.flat().sort()).toEqual(["opened", "received", "renewed"]);
});
