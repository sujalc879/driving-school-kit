// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ init: vi.fn(), captureEvent: vi.fn(), segments: ["(owner)"] }));
vi.mock("@sentry/react-native", () => ({ init: mocks.init, captureEvent: mocks.captureEvent }));
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({ useSegments: () => mocks.segments }));

const entry = `${location.origin}/_expo/static/js/web/entry-1f2e.js`;
const secret = "Ravi Kumar +919999912345";
/** An error as a browser throws it from our own bundle. */
function broken(line = 1, make: (text: string) => Error = (text) => new TypeError(text)) {
  const error = make(`Cannot show ${secret}`);
  error.stack = `TypeError: Cannot show ${secret}\n    at StudentCard (${entry}:${line}:23456)`;
  return error;
}
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const sent = () => mocks.captureEvent.mock.calls.map(([report]) => report);

type UseAction = typeof import("../ui/forms").useAction;
const form: { run?: ReturnType<UseAction>["run"] } = {};
/** A form that shows only the text of its last error. */
function Form({ useAction }: { useAction: UseAction }) {
  const { run, error } = useAction();
  form.run = run;
  return error;
}

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
let listeners: [string, EventListenerOrEventListenerObject][];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("EXPO_PUBLIC_SENTRY_DSN", "https://public@sentry.example.test/2");
  vi.stubEnv("EXPO_PUBLIC_APP_ENV", "staging");
  vi.stubEnv("EXPO_PUBLIC_APP_RELEASE", "0123abc");
  // Every test starts the app again.
  vi.resetModules();
  listeners = [];
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(
    (name: string, handler: EventListenerOrEventListenerObject) => {
      listeners.push([name, handler]);
      add(name, handler);
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  for (const [name, handler] of listeners) window.removeEventListener(name, handler);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("shows and reports a broken screen once", async () => {
  mocks.segments = ["(owner)", "students", "[id]"];
  const { ErrorScreen, ScreenName, startMonitoring } = await import("./index");
  startMonitoring();
  await act(async () => root.render(createElement(ScreenName)));
  await settle();
  // The package is big. It loads with the first report.
  expect(mocks.init).not.toHaveBeenCalled();
  const retry = vi.fn(async () => {});
  for (let i = 0; i < 3; i++) {
    const error = broken();
    await act(async () => root.render(createElement(ErrorScreen, { error, retry })));
  }
  await settle();
  expect(container.textContent).toBe(
    "Something went wrongThis screen could not be shown. Nothing was changed.Try again",
  );
  container.querySelector<HTMLElement>('[role="button"]')?.click();
  expect(retry).toHaveBeenCalledOnce();

  expect(sent()).toEqual([
    {
      level: "error",
      exception: {
        values: [
          {
            type: "TypeError",
            value: `StudentCard in ${entry}`,
            stacktrace: {
              frames: [
                {
                  function: "StudentCard",
                  filename: entry,
                  abs_path: entry,
                  lineno: 1,
                  colno: 23456,
                  in_app: true,
                },
              ],
            },
          },
        ],
      },
      tags: {
        service: "app",
        event: "screen_failed",
        screen: "/(owner)/students/[id]",
        platform: "web",
      },
    },
  ]);
  const [options] = mocks.init.mock.calls[0] ?? [];
  expect(mocks.init).toHaveBeenCalledOnce();
  expect(options).toMatchObject({
    dsn: "https://public@sentry.example.test/2",
    environment: "staging",
    release: "0123abc",
    defaultIntegrations: false,
    integrations: [],
    enableNative: false,
    maxBreadcrumbs: 0,
  });
  // The package may only pass on what we built.
  const [report, hint] = mocks.captureEvent.mock.calls[0] ?? [];
  expect(options.beforeSend(report, hint)).toBe(report);
  for (const originalException of [undefined, "text", new Error(secret), { ...report }])
    expect(options.beforeSend(report, { originalException })).toBeNull();
  expect(options.beforeBreadcrumb({ message: secret })).toBeNull();
});

it("reports mistakes of the app and nothing that belongs to a normal day", async () => {
  const { startMonitoring } = await import("./index");
  const { ApiError } = await import("../api/client");
  const { useAction } = await import("../ui/forms");
  startMonitoring();
  startMonitoring();
  const page = (error: unknown) => window.dispatchEvent(new ErrorEvent("error", { error }));
  const reject = (reason: unknown) =>
    window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
  const within = (error: Error) => Object.assign(error, { stack: broken().stack });

  for (const error of [
    null,
    undefined,
    within(new ApiError(500, "INTERNAL_ERROR", secret)),
    within(new TypeError("Failed to fetch")),
    within(new TypeError("NetworkError when attempting to fetch resource.")),
    within(new TypeError("Load failed")),
    within(new TypeError("Network request failed")),
    within(Object.assign(new Error("Stopped"), { name: "AbortError" })),
    within(new Error("Choose a file")),
    // A browser extension that fails on our page.
    Object.assign(new TypeError(secret), {
      stack: "TypeError\n    at x (chrome-extension://abcdef/content.js:1:2)",
    }),
  ]) {
    page(error);
    reject(error);
  }
  await settle();
  expect(sent()).toEqual([]);

  page(broken(1));
  reject(broken(2, (text) => new RangeError(text)));
  await act(async () => root.render(createElement(Form, { useAction })));
  await act(async () =>
    form.run?.(async () => {
      throw broken(3);
    }),
  );
  await settle();
  expect(container.textContent).toBe("Something went wrong. Try again.");
  expect(sent().map(({ tags, exception }) => [tags.event, exception.values[0].type])).toEqual([
    ["page_error", "TypeError"],
    ["page_error", "RangeError"],
    ["action_failed", "TypeError"],
  ]);
  expect(JSON.stringify(sent())).not.toMatch(/Ravi|99999/);

  // A mistake that repeats all day must not use up the month's reports.
  for (let line = 10; line < 60; line++) page(broken(line));
  await settle();
  expect(sent()).toHaveLength(20);
});

it("sends a test error when somebody asks for it", async () => {
  const { startMonitoring } = await import("./index");
  startMonitoring();
  // A browser names our own script here. Node names a file on this computer.
  const before = Error.prepareStackTrace;
  Error.prepareStackTrace = () => `TypeError: Test\n    at start (${entry}:1:2)`;
  try {
    window.dispatchEvent(new Event("test-report"));
  } finally {
    Error.prepareStackTrace = before;
  }
  await settle();
  expect(sent()).toMatchObject([{ tags: { service: "app", event: "test_report" } }]);
});

it("stays off without an address", async () => {
  vi.stubEnv("EXPO_PUBLIC_SENTRY_DSN", "");
  const { ErrorScreen, startMonitoring } = await import("./index");
  startMonitoring();
  const retry = vi.fn(async () => {});
  await act(async () => root.render(createElement(ErrorScreen, { error: broken(), retry })));
  await settle();
  expect(container.textContent).toContain("Something went wrong");
  expect(listeners).toEqual([]);
  expect(mocks.init).not.toHaveBeenCalled();
  expect(mocks.captureEvent).not.toHaveBeenCalled();
});
