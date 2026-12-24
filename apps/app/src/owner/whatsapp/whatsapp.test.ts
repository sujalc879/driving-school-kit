// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import {
  fakeSignup,
  type MessageView,
  requestIdSchema,
  type SignupAttempt,
  type WhatsappState,
} from "@ds/shared/contract";
import { setTestNow } from "@ds/shared/time";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WhatsappSettings from "../../../app/(owner)/settings/whatsapp";
import { ApiError, type RequestApi } from "../../api/client";
import { Connect as NativeConnect } from "./connect.native";
import { checklist, connectionText, messageText, reasonText, templateText } from "./labels";
import { MessageHistory } from "./messages";
import { type FacebookSdk, loadMeta, openSignup } from "./meta-signup";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  openBrowser: vi.fn(),
  session: { identity: 1, state: { next: "signed_in" } },
}));
const request = mocks.request as ReturnType<typeof vi.fn<RequestApi>>;
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({ useRouter: () => ({}), useIsFocused: () => true }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: mocks.openBrowser }));
vi.mock("../../auth/context", () => ({
  useAuth: () => ({ sessions: { ...mocks.session, request: mocks.request } }),
}));

const start = "2027-01-04T06:00:00+05:30";
const settings = {
  name: "Test",
  address: null,
  phone: null,
  workingDays: [1, 2],
  receiptPrefix: "TMS",
  hasLogo: false,
  readOnly: false,
  today: "2027-01-04",
};
const disconnected: WhatsappState = {
  schoolName: "Test Motor School",
  status: "disconnected",
  reason: null,
  displayName: null,
  displayPhone: null,
  quality: null,
  lastCheckedAt: null,
  templates: [],
  billing: "unknown",
  test: "pending",
  testReason: null,
  failedCount: 0,
  readOnly: false,
  driver: "fake",
  webUrl: "http://localhost:8081/settings/whatsapp",
};
const connecting: WhatsappState = {
  ...disconnected,
  status: "connecting",
  reason: "test_pending",
  displayName: "Test Motor School",
  displayPhone: "+919999900000",
  billing: "confirmed",
  templates: [
    { name: "admission_receipt", language: "en", version: 1, status: "approved", reason: null },
    { name: "lesson_completed", language: "en", version: 1, status: "pending", reason: null },
  ],
};
const attempt: SignupAttempt = {
  attemptId: randomUUID(),
  state: "one-time-state",
  expiresAt: "2027-01-04T01:00:00.000Z",
  appId: "0",
  configId: "0",
  graphVersion: "v0.0",
};

let state: WhatsappState;
let messages: MessageView[];
let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
const write = vi.fn<RequestApi>();
const writes = (path: string) => write.mock.calls.filter(([called]) => called.endsWith(path));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setTestNow(start);
  client = new QueryClient();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  state = disconnected;
  messages = [];
  request.mockImplementation(async (path, options) => {
    if (path === "/v1/owner/settings") return { ...settings, readOnly: state.readOnly };
    if (options?.method === "POST") return write(path, options);
    if (path === "/v1/owner/whatsapp") return state;
    if (path.includes("/messages?")) return { items: messages, nextCursor: null };
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  onlineManager.setOnline(true);
  setTestNow(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  document.head.querySelectorAll("script").forEach((script) => {
    script.remove();
  });
});

const advance = (ms = 25) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
async function render(element: ReactElement) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)));
  await advance();
}
const buttons = () =>
  Array.from(container.querySelectorAll<HTMLElement>("[role=button],[role=checkbox],button"));
function button(label: string) {
  const found = buttons().find((el) => el.textContent === label);
  if (!found) throw Error(`Missing ${label} · ${container.textContent}`);
  return found;
}
async function click(label: string, twice = false) {
  const element = button(label);
  await act(async () => {
    element.click();
    if (twice) element.click();
  });
  await advance();
}
async function fill(label: string, value: string) {
  const input = container.querySelector(`[aria-label="${label}"]`);
  if (!input) throw new Error(`Missing ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("simulates a connection without Meta and repeats a lost answer unchanged", async () => {
  write.mockImplementation(async (path) =>
    path.endsWith("/signup") ? attempt : { id: attempt.attemptId },
  );
  await render(createElement(WhatsappSettings));
  expect(container.textContent).toContain("Not connected");
  expect(container.textContent).toContain("Connect WhatsApp for Test Motor School");
  expect(container.textContent).toContain("Simulation · Nothing is sent to Meta");
  expect(container.textContent).not.toContain("Meta billing");

  await click("Use a new number that is not on WhatsApp");
  expect(button("Simulate connection").getAttribute("aria-disabled")).toBe("true");
  await fill("Six-digit PIN", "12-34 567");
  const lost = write.getMockImplementation();
  write.mockImplementation(async (path, options) => {
    if (path.endsWith("/connect")) throw new TypeError("connection lost");
    return lost?.(path, options);
  });
  await click("Simulate connection", true);
  expect(container.textContent).toContain("The server did not confirm this. Try again.");
  if (lost) write.mockImplementation(lost);
  state = { ...disconnected, status: "connecting" };
  await click("Try again", true);

  expect(writes("/signup")).toHaveLength(1);
  expect(writes("/connect")).toHaveLength(2);
  const [first, second] = writes("/connect");
  expect(first?.[1]?.body).toEqual({
    attemptId: attempt.attemptId,
    state: attempt.state,
    mode: "new",
    pin: "123456",
    ...fakeSignup(attempt.attemptId, "new"),
  });
  expect(second?.[1]?.body).toEqual(first?.[1]?.body);
  await advance();
  expect(container.textContent).toContain("Connecting");
  expect(container.textContent).not.toContain("Simulate connection");
  expect(document.querySelector("script[src*=facebook]")).toBeNull();

  // The page follows the setup by itself, then stops asking once it is settled.
  state = { ...connecting, status: "connected", reason: null, test: "passed" };
  await advance(20_000);
  expect(container.textContent).toContain("Connected");
  expect(container.textContent).toContain("Simulation · Nothing is sent to Meta");
  const count = request.mock.calls.length;
  await advance(120_000);
  expect(request.mock.calls).toHaveLength(count);
});

it("lets nobody connect or test while the school is read-only or offline", async () => {
  state = { ...connecting, readOnly: true };
  await render(createElement(WhatsappSettings));
  await click("Start test");
  await click("Start over");
  await click("Simulate connection");
  expect(write).not.toHaveBeenCalled();
  state = connecting;
  await click("Refresh status");
  await act(async () => onlineManager.setOnline(false));
  await click("Start test");
  expect(write).not.toHaveBeenCalled();
  await act(async () => onlineManager.setOnline(true));
  // Coming back online never repeats a press.
  await advance(1000);
  expect(write).not.toHaveBeenCalled();
});

it("shows the test phrase until it ends and the checklist in words", async () => {
  state = connecting;
  const challenge = {
    id: randomUUID(),
    phrase: "TEST 7K3M-Q9XD",
    expiresAt: "2027-01-04T00:40:00.000Z",
  };
  write
    .mockRejectedValueOnce(new ApiError(503, "SERVICE_UNAVAILABLE", "Unavailable"))
    .mockResolvedValue(challenge);
  await render(createElement(WhatsappSettings));
  expect(container.textContent).toContain("• To do · Message templates · 1 of 2 approved");
  expect(container.textContent).toContain("✓ Done · Payment method in Meta · Confirmed by Meta");
  expect(container.textContent).toContain("• To do · Owner test · Not done yet");
  expect(container.textContent).toContain("Lesson update · Waiting for approval");
  await click("Start test");
  expect(container.textContent).toContain("The server did not confirm this");
  await click("Start test", true);
  expect(write).toHaveBeenCalledTimes(2);
  expect(write.mock.calls[1]?.[1]?.body).toEqual(write.mock.calls[0]?.[1]?.body);
  expect(container.textContent).toContain("Send exactly this to +919999900000:TEST 7K3M-Q9XD");
  expect(container.textContent).toContain("Valid until 6:10 AM");
  // The phrase never enters the query cache.
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain("7K3M");
  state = { ...connecting, test: "sent" };
  await advance(4100);
  expect(container.textContent).toContain("The reply is on its way");
  state = { ...connecting, status: "connected", reason: null, test: "passed" };
  await advance(4100);
  expect(container.textContent).not.toContain("7K3M");
  expect(container.textContent).not.toContain("Start a new test");
  const count = request.mock.calls.length;
  await advance(60_000);
  expect(request.mock.calls).toHaveLength(count);
  // A later test, for example after changing the number, never shows the old phrase again.
  state = { ...connecting, test: "failed", testReason: "same_number" };
  await click("Refresh status");
  expect(container.textContent).toContain("The message came from the school's own number");
  expect(container.textContent).not.toContain("7K3M");
});

const failed: MessageView = {
  id: randomUUID(),
  studentId: randomUUID(),
  createdAt: "2027-01-04T01:35:00.000Z",
  template: "lesson_completed",
  status: "failed",
  reason: "meta_131026",
  paymentId: null,
  canResend: true,
};
it("shows readable history and resends once with one request ID", async () => {
  const history = (readOnly = false) =>
    createElement(MessageHistory, { studentId: failed.studentId, readOnly });
  await render(history());
  expect(container.textContent).toContain("No messages yet.");
  messages = [
    failed,
    { ...failed, id: randomUUID(), status: "skipped", reason: "opted_out", canResend: false },
    {
      ...failed,
      id: randomUUID(),
      status: "uncertain",
      reason: "delivery_uncertain",
      canResend: false,
    },
  ];
  await act(async () => client.invalidateQueries());
  await advance();
  expect(container.textContent).toContain("Lesson update04 Jan 2027 · 7:05 AM");
  expect(container.textContent).toContain("Failed · this number can't receive it");
  expect(container.textContent).toContain("Not sent · the student sent STOP");
  expect(container.textContent).toContain("Not confirmed · WhatsApp did not answer");
  expect(buttons().filter((el) => el.textContent?.startsWith("Resend"))).toHaveLength(1);

  await render(history(true));
  await click("Resend lesson update");
  expect(write).not.toHaveBeenCalled();
  await render(history());
  write
    .mockRejectedValueOnce(new TypeError("connection lost"))
    .mockResolvedValueOnce({ id: randomUUID() })
    .mockRejectedValueOnce(new ApiError(409, "MESSAGE_NOT_RESENDABLE", "Not now."));
  await click("Resend lesson update", true);
  expect(write).toHaveBeenCalledOnce();
  expect(container.textContent).toContain("The server did not confirm this");
  await click("Resend lesson update", true);
  await click("Resend lesson update");
  const ids = write.mock.calls.map(([, options]) => requestIdSchema.parse(options?.body));
  expect(write.mock.calls.every(([path]) => path.endsWith(`/messages/${failed.id}/resend`))).toBe(
    true,
  );
  expect(ids[1]).toEqual(ids[0]);
  // The first two were one request. A new press after a confirmed answer is a new one.
  expect(ids[2]).not.toEqual(ids[0]);
  expect(container.textContent).toContain("Not now.");

  // The next answer is lost although the server saved the request. The list settles it.
  write.mockImplementationOnce(async () => {
    messages = [
      { ...failed, id: randomUUID(), status: "queued", reason: null, canResend: false },
      { ...failed, canResend: false },
    ];
    throw new TypeError("connection lost");
  });
  await click("Resend lesson update");
  await advance();
  expect(container.textContent).toContain("Waiting to send");
  expect(container.textContent).not.toContain("did not confirm");
  expect(buttons().filter((el) => el.textContent?.startsWith("Resend"))).toHaveLength(0);
});

it("explains every reason that the server can report", () => {
  for (const reason of [
    "school_read_only,opted_out,no_opt_in,guardian_consent_required,whatsapp_not_connected",
    "undone,payment_voided,already_delivered,student_archived,contact_changed,sender_changed",
    "template_not_approved,enrollment_cancelled,identity_conflict,receipt_unavailable",
    "attempts_exhausted,delivery_uncertain,code_expired,verification_failed,invalid_grant",
    "phone_mismatch,number_unverified,invalid_phone,mode_mismatch,number_in_use",
    "subscription_failed,registration_failed,templates_failed,provider_unavailable",
    "setup_interrupted,setup_in_progress,templates_pending,billing_unknown,billing_missing",
    "number_not_ready,test_pending,template_rejected,template_paused,template_disabled",
    "quality_low,token_revoked,number_missing,access_lost,test_expired,number_hidden",
    "same_number,sender_unclear,sender_opted_out,reply_failed",
  ].flatMap((line) => line.split(",")))
    expect(reasonText(reason), reason).not.toBe("Contact support");
  expect(reasonText("meta_999")).toBe("WhatsApp refused it (code 999)");
  expect(reasonText(null)).toBeNull();
  expect(messageText({ status: "read", reason: null })).toBe("Read");
  // A temporary refusal is tried again without the owner.
  expect(messageText({ status: "queued", reason: "meta_130429" })).toBe("Waiting to send");
  const expired = { reason: "code_expired" } as const;
  expect(connectionText({ status: "disconnected", ...expired })).toBe(reasonText("code_expired"));
  expect(connectionText({ status: "connected", ...expired })).toBe(
    `The last try to connect did not work. ${reasonText("code_expired")}`,
  );
  expect(connectionText({ status: "connected", reason: "setup_in_progress" })).toBe(
    reasonText("setup_in_progress"),
  );
  expect(messageText({ status: "historical", reason: "x" })).toBe(
    "Recorded before WhatsApp was set up",
  );
  expect(checklist(disconnected).every((step) => !step.done)).toBe(true);
  const template = { name: "payment_receipt", language: "en", version: 1 } as const;
  for (const [status, reason, text] of [
    ["rejected", "INVALID_FORMAT", "Rejected · Meta's reason: invalid format"],
    ["paused", "NONE", "Paused"],
    ["disabled", "template_mismatch", "Can't be used · Its text was changed in Meta"],
    ["disabled", "category_changed", "Can't be used · Meta changed its category"],
  ] as const)
    expect(templateText({ ...template, status, reason })).toBe(`Payment receipt · ${text}`);
});

const live = { ...attempt, appId: "55", configId: "66", graphVersion: "v25.0" };
const facebook = "https://www.facebook.com";
const finish = (event = "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", extra = {}) => ({
  type: "WA_EMBEDDED_SIGNUP",
  event,
  data: { phone_number_id: "200", waba_id: "100" },
  ...extra,
});
/** jsdom accepts only real windows as message sources, so frames stand in for popups. */
function frame() {
  const element = document.createElement("iframe");
  container.append(element);
  return element.contentWindow;
}
/** A popup that answers when the test says so. */
function popup() {
  let callback: (response: unknown) => void = () => {};
  const sdk = {
    init: vi.fn(),
    login: vi.fn((answer: typeof callback, _options: object) => {
      callback = answer;
    }),
  } satisfies FacebookSdk;
  const post = (data: unknown, origin: string, source: Window | null) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data: typeof data === "string" ? data : JSON.stringify(data),
        origin,
        source,
      }),
    );
  return { sdk, post, login: (response: unknown) => callback(response) };
}
const grant = { authResponse: { code: "one-time-code" } };
const result = { code: "one-time-code", wabaId: "100", phoneNumberId: "200" };

it("accepts only the popup's own answers, in either order", async () => {
  const [own, foreign] = [frame(), frame()];
  const { signal } = new AbortController();
  // The code arrives first here, so any message that is accepted would finish the sign-up.
  const first = popup();
  const one = openSignup(first.sdk, live, "coexistence", signal);
  expect(first.sdk.login.mock.calls[0]?.[1]).toEqual({
    config_id: "66",
    response_type: "code",
    override_default_response_type: true,
    extras: { setup: {}, featureType: "whatsapp_business_app_onboarding" },
  });
  const settled = vi.fn();
  void one.finally(settled);
  first.login(grant);
  const other = { ...finish(), data: { phone_number_id: "999", waba_id: "999" } };
  for (const [data, origin, source] of [
    [other, "https://evil.example", own],
    [other, "https://www.facebook.com.evil.example", own],
    [other, "http://www.facebook.com", own],
    [other, facebook, window],
    [other, facebook, null],
    [{ ...other, state: "someone-else" }, facebook, own],
    ["not json", facebook, own],
    [{ type: "other" }, facebook, own],
  ] as [unknown, string, Window | null][]) {
    first.post(data, origin, source);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled, `${origin} ${JSON.stringify(data)}`).not.toHaveBeenCalled();
  }
  first.post(finish(), facebook, own);
  expect(await one).toEqual(result);

  // The number arrives first here. Another Facebook window can't replace it.
  const second = popup();
  const two = openSignup(second.sdk, live, "new", signal);
  expect(second.sdk.login.mock.calls[0]?.[1]).toMatchObject({ extras: { setup: {} } });
  second.post(finish("FINISH"), "https://web.facebook.com", own);
  second.post({ ...other, event: "FINISH" }, facebook, foreign);
  second.login({ authResponse: { ...grant.authResponse, state: live.state } });
  expect(await two).toEqual(result);
});

it("ends cleanly when the popup is closed, wrong, silent or no longer wanted", async () => {
  const own = frame();
  const removed = vi.spyOn(window, "removeEventListener");
  const run = (mode: "coexistence" | "new" = "coexistence") => {
    const controller = new AbortController();
    const window = popup();
    return { ...window, controller, done: openSignup(window.sdk, live, mode, controller.signal) };
  };
  const cancelled = run();
  cancelled.post({ type: "WA_EMBEDDED_SIGNUP", event: "CANCEL" }, facebook, own);
  expect(await cancelled.done).toBeNull();
  const closed = run();
  closed.login({ status: "unknown" });
  expect(await closed.done).toBeNull();
  const left = run();
  left.controller.abort();
  expect(await left.done).toBeNull();
  left.login(grant);

  const broken = run();
  broken.post({ type: "WA_EMBEDDED_SIGNUP", event: "ERROR" }, facebook, own);
  await expect(broken.done).rejects.toThrow("Meta reported a problem");
  const wrong = run("new");
  wrong.post(finish(), facebook, own);
  await expect(wrong.done).rejects.toThrow("did not match your choice");
  const stolen = run();
  stolen.login({ authResponse: { ...grant.authResponse, state: "another" } });
  await expect(stolen.done).rejects.toThrow("another request");
  const silent = run();
  silent.login(grant);
  const rejection = expect(silent.done).rejects.toThrow("did not return a phone number");
  await vi.advanceTimersByTimeAsync(15_000);
  await rejection;
  expect(removed.mock.calls.filter(([type]) => type === "message")).toHaveLength(7);
});

it("loads Meta only after an explicit live start and opens the popup from the second press", async () => {
  state = { ...disconnected, driver: "meta" };
  write.mockImplementation(async (path) =>
    path.endsWith("/signup") ? live : { id: live.attemptId },
  );
  await render(createElement(WhatsappSettings));
  const script = () => document.querySelector<HTMLScriptElement>("script[src*=facebook]");
  expect(script()).toBeNull();
  expect(container.textContent).not.toContain("Simulation");
  await click("Connect WhatsApp");
  expect(script()?.src).toBe("https://connect.facebook.net/en_US/sdk.js");
  // A blocked script can be tried again.
  await act(async () => script()?.onerror?.(new Event("error")));
  await advance();
  expect(container.textContent).toContain("Meta's sign-up did not load");
  expect(script()).toBeNull();
  await click("Connect WhatsApp");
  const { sdk, post, login } = popup();
  vi.stubGlobal("FB", sdk);
  await act(async () => script()?.onload?.(new Event("load")));
  await advance();
  expect(sdk.init).toHaveBeenCalledWith({
    appId: "55",
    version: "v25.0",
    xfbml: false,
    autoLogAppEvents: false,
  });
  expect(sdk.login).not.toHaveBeenCalled();
  await click("Continue with Facebook");
  expect(sdk.login).toHaveBeenCalledOnce();
  const own = frame();
  await act(async () => {
    login(grant);
    post(finish(), facebook, own);
  });
  await advance();
  expect(writes("/connect")[0]?.[1]?.body).toEqual({
    attemptId: live.attemptId,
    state: live.state,
    mode: "coexistence",
    ...result,
  });
  // Codes and state travel only in request bodies.
  for (const [path] of request.mock.calls)
    expect(path).not.toMatch(/one-time|state|code|clientRequestId/);
  await loadMeta(live);
  expect(document.querySelectorAll("script[src*=facebook]")).toHaveLength(1);
});

it("opens only the plain web page from the mobile app and refreshes on return", async () => {
  await render(createElement(NativeConnect, { state: connecting }));
  mocks.openBrowser.mockResolvedValueOnce({ type: "opened" });
  const refresh = vi.spyOn(client, "invalidateQueries");
  await click("Continue in browser", true);
  expect(mocks.openBrowser.mock.calls).toEqual([["http://localhost:8081/settings/whatsapp"]]);
  expect(refresh).toHaveBeenCalledWith({ queryKey: ["owner", "whatsapp"] });
  mocks.openBrowser.mockRejectedValueOnce(new Error("private detail"));
  await click("Continue in browser");
  expect(container.textContent).toContain("No browser could be opened on this device.");
  expect(container.textContent).not.toContain("private detail");
  expect(write).not.toHaveBeenCalled();
});
