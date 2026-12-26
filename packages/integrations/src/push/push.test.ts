import { randomUUID } from "node:crypto";
import { pushChannel } from "@ds/shared/contract";
import { afterEach, expect, it, vi } from "vitest";
import { ExpoPush, FakePush, PushError, type PushMessage, pushDriver } from "./index.js";

const token = "ExponentPushToken[private-phone-1]";
const other = "ExponentPushToken[private-phone-2]";
const eventId = randomUUID();
const message: PushMessage = {
  eventId,
  kind: "schedule_changed",
  title: "Class moved",
  body: "Ravi, 09 Dec 2026, 6:00 PM",
  devices: [
    { id: "phone-row-1", token },
    { id: "phone-row-2", token: other },
  ],
};
const answer = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
function server(...answers: (() => Response | Promise<Response>)[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (!next) throw Error("Unexpected request");
    return next();
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const driver = (options: ConstructorParameters<typeof ExpoPush>[0] = {}) =>
  new ExpoPush({ retryMinTimeout: 1, ...options });
afterEach(() => vi.unstubAllGlobals());

it("chooses the fake driver unless Expo is asked for", () => {
  expect(pushDriver({})).toBeInstanceOf(FakePush);
  expect(pushDriver({ PUSH_DRIVER: "" })).toBeInstanceOf(FakePush);
  expect(pushDriver({ PUSH_DRIVER: "fake", NODE_ENV: "production" })).toBeInstanceOf(FakePush);
  expect(pushDriver({ PUSH_DRIVER: "expo", NODE_ENV: "production" }).name).toBe("expo");
  // Production has to say what it wants, and a test can never reach the network.
  expect(() => pushDriver({ NODE_ENV: "production" })).toThrow();
  expect(() => pushDriver({ PUSH_DRIVER: "other" })).toThrow();
  expect(() => pushDriver({ PUSH_DRIVER: "expo", NODE_ENV: "test" })).toThrow("fake push");
});

it("sends one request with one entry per phone and keeps their order", async () => {
  const fetch = server(() =>
    answer({
      data: [
        { status: "ok", id: "ticket-1" },
        {
          status: "error",
          message: `"${other}" is not a registered push notification recipient`,
          details: { error: "DeviceNotRegistered", expoPushToken: other },
        },
      ],
    }),
  );
  expect(await driver({ accessToken: "secret-access-token" }).send(message)).toEqual([
    { deviceId: "phone-row-1", ticket: "ticket-1" },
    { deviceId: "phone-row-2", error: "DeviceNotRegistered" },
  ]);
  expect(fetch).toHaveBeenCalledOnce();
  const [url, init] = fetch.mock.calls[0] ?? [];
  expect(url).toBe("https://exp.host/--/api/v2/push/send");
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer secret-access-token");
  const entry = {
    title: "Class moved",
    body: "Ravi, 09 Dec 2026, 6:00 PM",
    data: { kind: "schedule_changed" },
    channelId: pushChannel,
    sound: "default",
    priority: "high",
    ttl: 86_400,
    collapseId: eventId,
    tag: eventId,
  };
  expect(JSON.parse(String(init?.body))).toEqual([
    { to: token, ...entry },
    { to: other, ...entry },
  ]);
});

it("talks to Expo without repeating a token", async () => {
  const quoted = `"${token}" and "${other}" were refused`;
  const cases: [() => Response | Promise<Response>, string, boolean, number][] = [
    [
      () => answer({ errors: [{ code: "VALIDATION_ERROR", message: quoted }] }, 400),
      "VALIDATION_ERROR",
      false,
      1,
    ],
    [
      () => answer({ errors: [{ code: "UNAUTHORIZED", message: quoted }] }, 401),
      "UNAUTHORIZED",
      false,
      1,
    ],
    [() => answer({ errors: [{ code: quoted, message: quoted }] }, 400), "expo_400", false, 1],
    [() => answer(quoted, 502), "expo_502", true, 1],
    [
      () => answer({ errors: [{ code: "TOO_MANY_REQUESTS", message: quoted }] }, 429),
      "TOO_MANY_REQUESTS",
      true,
      3,
    ],
    [() => answer({ data: [{ status: "ok", id: "only-one" }] }), "expo_unreachable", true, 1],
    [() => answer(quoted), "expo_200", true, 1],
    [() => Promise.reject(new TypeError(quoted)), "expo_unreachable", true, 1],
  ];
  for (const [respond, code, retryable, requests] of cases) {
    const fetch = server(respond);
    const error = await driver()
      .send(message)
      .catch((failure: unknown) => failure);
    expect(error, code).toBeInstanceOf(PushError);
    expect(error, code).toMatchObject({ code, retryable });
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain("private-phone");
    expect(fetch, code).toHaveBeenCalledTimes(requests);
  }
  // A ticket can carry any text. Only a plain code comes back.
  server(() =>
    answer({
      data: [
        { status: "error", message: quoted, details: { error: quoted } },
        { status: "error", message: quoted },
      ],
    }),
  );
  expect(await driver().send(message)).toEqual([
    { deviceId: "phone-row-1", error: "expo_error" },
    { deviceId: "phone-row-2", error: "expo_error" },
  ]);
});

it("stops waiting for a silent server", async () => {
  server(() => new Promise<Response>(() => {}));
  const waiting = driver({ timeoutMs: 20 });
  await expect(waiting.send(message)).rejects.toMatchObject({
    code: "expo_timeout",
    retryable: true,
  });
  await expect(waiting.receipts(["ticket-1"])).rejects.toMatchObject({ code: "expo_timeout" });
});

it("reads receipts in batches and leaves out the ones without an answer", async () => {
  const tickets = Array.from({ length: 301 }, (_, i) => `ticket-${i}`);
  const fetch = server(
    () =>
      answer({
        data: {
          "ticket-0": { status: "ok" },
          "ticket-1": {
            status: "error",
            message: `"${token}" is gone`,
            details: { error: "DeviceNotRegistered" },
          },
        },
      }),
    () => answer({ data: { "ticket-300": { status: "error", message: token } } }),
  );
  const receipts = await driver().receipts(tickets);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]?.[0]).toBe("https://exp.host/--/api/v2/push/getReceipts");
  expect(Object.fromEntries(receipts)).toEqual({
    "ticket-0": { delivered: true },
    "ticket-1": { delivered: false, error: "DeviceNotRegistered" },
    "ticket-300": { delivered: false, error: "expo_error" },
  });
  expect(await driver().receipts([])).toEqual(new Map());
  expect(fetch).toHaveBeenCalledTimes(2);
});
