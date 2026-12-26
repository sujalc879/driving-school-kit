// @vitest-environment jsdom
import type { Role } from "@ds/shared/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, type RequestApi } from "../api/client";
import { NotificationCard, NotificationSetting, PushRegistration } from "./index.native";
import { pushScreen } from "./screen";
import type { PushDevice, PushPermission } from "./types";

type Listeners = Parameters<PushDevice["listen"]>[0];
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  push: vi.fn(),
  settings: vi.fn(),
  segments: ["(trainer)", "today"],
  identity: 1,
  state: { next: "signed_in", role: "trainer" } as { next: string; role?: string },
  choice: null as string | null,
  on: undefined as unknown,
  stop: vi.fn(),
  phone: {
    supported: true,
    current: "askable",
    answer: "granted",
    token: "ExponentPushToken[phone-1]",
  },
}));
const request = mocks.request as ReturnType<typeof vi.fn<RequestApi>>;
vi.mock("react-native", async () => ({
  ...(await vi.importActual<object>("react-native-web")),
  Linking: { openSettings: mocks.settings },
}));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => {
  const router = { push: mocks.push };
  return { useRouter: () => router, useSegments: () => mocks.segments };
});
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    sessions: { identity: mocks.identity, request: mocks.request },
    state: mocks.state,
  }),
}));
vi.mock("./device", () => ({
  pushDevice: {
    get supported() {
      return mocks.phone.supported;
    },
    permission: async () => mocks.phone.current as PushPermission,
    ask: async () => {
      mocks.phone.current = mocks.phone.answer;
      return mocks.phone.answer as PushPermission;
    },
    token: async () => mocks.phone.token,
    listen: async (on: Listeners) => {
      mocks.on = on;
      return mocks.stop;
    },
    readChoice: async () => mocks.choice,
    saveChoice: async (choice) => {
      mocks.choice = choice;
    },
  } satisfies PushDevice,
}));

let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
const view = () =>
  act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(PushRegistration),
        createElement(NotificationCard),
        createElement(NotificationSetting),
      ),
    ),
  );
const settle = () => act(async () => vi.advanceTimersByTimeAsync(20));
async function open() {
  await view();
  await settle();
  return container.textContent;
}
async function press(label: string, index = 0) {
  const buttons = Array.from(container.querySelectorAll<HTMLElement>('[role="button"],button'));
  const button = buttons.filter((b) => b.textContent === label)[index];
  if (!button) throw new Error(`Missing button: ${label}`);
  await act(async () => button.click());
  await settle();
  return container.textContent;
}
/** Someone else signs in, or the same person starts again. */
function signIn(role: Role | null) {
  mocks.identity++;
  mocks.state = role ? { next: "signed_in", role } : { next: "signed_out" };
  mocks.segments = role ? [`(${role})`, "home"] : ["(auth)", "login"];
  client.clear();
}
const registered = () =>
  request.mock.calls.map(([path, options]) => [options?.method, path, options?.body]);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  client = new QueryClient();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mocks.choice = null;
  mocks.on = undefined;
  mocks.identity = 1;
  mocks.state = { next: "signed_in", role: "trainer" };
  mocks.segments = ["(trainer)", "today"];
  Object.assign(mocks.phone, {
    supported: true,
    current: "askable",
    answer: "granted",
    token: "ExponentPushToken[phone-1]",
  });
  request.mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const post = (token = mocks.phone.token) => ["POST", "/v1/devices", { expoPushToken: token }];

it("asks once and registers this phone", async () => {
  // Nothing happens before the person has read what the notifications are for.
  expect(await open()).toContain(
    "We can tell you when a class changes or a new student joins you.",
  );
  expect(container.textContent).not.toMatch(/fee|payment|balance|WhatsApp/i);
  expect(request).not.toHaveBeenCalled();
  expect(await press("Turn on notifications")).toContain("On.");
  expect(container.textContent).not.toContain("Get notified on this phone");
  expect(registered()).toEqual([post()]);

  // The next start registers again without a question.
  signIn("trainer");
  expect(await open()).toContain("On.");
  expect(registered()).toEqual([post(), post()]);

  // The phone gets a new token while the app is open.
  mocks.phone.token = "ExponentPushToken[phone-2]";
  await act(async () => (mocks.on as Listeners).renewed());
  await settle();
  expect(registered().at(-1)).toEqual(post("ExponentPushToken[phone-2]"));
});

it("remembers Not now, a refusal and Off until someone else signs in", async () => {
  await open();
  await press("Not now");
  expect(container.textContent).not.toContain("Get notified on this phone");
  expect(container.textContent).toContain("Off.");
  signIn("trainer");
  await open();
  expect(container.textContent).not.toContain("Get notified on this phone");
  expect(request).not.toHaveBeenCalled();

  // The phone's own question was refused for good.
  mocks.phone.answer = "blocked";
  expect(await press("Turn on notifications")).toContain("Blocked in this phone's settings.");
  await press("Open phone settings");
  expect(mocks.settings).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
  // The person allowed it in the phone's settings and came back.
  mocks.phone.current = "granted";
  await act(async () => void client.invalidateQueries({ queryKey: ["push"] }));
  await settle();
  expect(container.textContent).toContain("On.");

  expect(await press("Turn off notifications")).toContain("Off.");
  expect(registered()).toEqual([post(), ["DELETE", "/v1/devices", undefined]]);
  signIn("trainer");
  expect(await open()).toContain("Off.");
  expect(registered()).toHaveLength(2);

  // Signing out clears the choice for the next person on this phone.
  signIn(null);
  await open();
  expect(container.textContent).toBe("");
  expect(mocks.choice).toBeNull();
  signIn("owner");
  expect(await open()).toContain("On.");
  expect(registered().at(-1)).toEqual(post());
});

it("explains a build without notifications and stays out of the admin's way", async () => {
  mocks.phone.supported = false;
  expect(await open()).toBe(
    "Notifications on this phoneThis version of the app can't receive notifications. ",
  );
  expect(mocks.on).toBeUndefined();
  mocks.phone.supported = true;
  mocks.phone.current = "granted";
  signIn("admin");
  expect(await open()).toBe("");
  expect(request).not.toHaveBeenCalled();
});

it("says when the server could not be reached and tries again", async () => {
  mocks.phone.current = "granted";
  request.mockRejectedValue(new ApiError(403, "FORBIDDEN", "Access denied"));
  expect(await open()).toContain("Access denied");
  request.mockResolvedValue(undefined);
  expect(await press("Try again")).toContain("On.");
  request.mockRejectedValue(new TypeError("Network request failed"));
  expect(await press("Turn off notifications")).toContain("Connection unavailable");
  // Nothing was turned off, so the screen must not say so.
  expect(container.textContent).toContain("On.");
  expect(mocks.choice).toBeNull();
});

it("opens the right screen from a push", async () => {
  const table = [
    ["trainer", "new_student", "/(trainer)/my-students"],
    ["trainer", "schedule_changed", "/(trainer)/today"],
    ["owner", "message_failed", "/(owner)/home"],
    ["owner", "whatsapp_action_needed", "/(owner)/settings/whatsapp"],
    ["owner", "receipt_failed", "/(owner)/home"],
    ["owner", "report_failed", "/(owner)/fees"],
    ["owner", "schedule_failed", "/(owner)/schedule"],
    // Meant for someone else, unknown or damaged.
    ["trainer", "message_failed", "/(trainer)/today"],
    ["owner", "new_student", "/(owner)/home"],
    ["owner", "unknown", "/(owner)/home"],
  ] as const;
  for (const [role, kind, screen] of table)
    expect(pushScreen({ kind, url: "https://evil.example" }, role), kind).toBe(screen);
  for (const data of [undefined, null, "schedule_changed", {}])
    expect(pushScreen(data, "trainer")).toBe("/(trainer)/today");

  // The tap started the app. Wait for sign-in and for the person's own screens.
  mocks.phone.current = "granted";
  mocks.state = { next: "restoring" };
  mocks.segments = ["(auth)", "login"];
  await open();
  const on = mocks.on as Listeners;
  await act(async () => on.opened({ kind: "new_student" }));
  mocks.state = { next: "signed_in", role: "trainer" };
  await open();
  expect(mocks.push).not.toHaveBeenCalled();
  mocks.segments = ["(trainer)", "today"];
  await open();
  expect(mocks.push.mock.calls).toEqual([["/(trainer)/my-students"]]);
  await open();
  expect(mocks.push).toHaveBeenCalledOnce();
  // With the app open it goes there at once, and a push refreshes what is on screen.
  const refresh = vi.spyOn(client, "invalidateQueries");
  await act(async () => on.received());
  expect(refresh).toHaveBeenCalledWith({ queryKey: ["trainer"] });
  await act(async () => on.opened({ kind: "schedule_changed" }));
  expect(mocks.push).toHaveBeenLastCalledWith("/(trainer)/today");

  // Someone who has to sign in again still gets there. A push carries only its kind, so
  // another person just sees their own first screen.
  signIn(null);
  await open();
  await act(async () => on.opened({ kind: "new_student" }));
  expect(mocks.push).toHaveBeenCalledTimes(2);
  signIn("owner");
  await open();
  expect(mocks.push).toHaveBeenLastCalledWith("/(owner)/home");
  expect(mocks.push).toHaveBeenCalledTimes(3);
});
