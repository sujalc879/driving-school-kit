import { randomUUID } from "node:crypto";
import { setTestNow } from "@ds/shared/time";
import { afterEach, expect, it, vi } from "vitest";
import { type LogFields, type Monitor, monitor, reportCrashes } from "./index.js";

const dsn = "https://public@sentry.example.test/1";
const secrets = ["Ravi Kumar", "+919999912345", "9999912345", "Bearer abc.def", "hunter2-password"];
const quoted = `No student ${secrets.join(" ")}`;

afterEach(() => setTestNow(null));

/** A monitor that writes into a list, and a Sentry that ends in this file. */
function capture(env: Record<string, string> = {}) {
  const lines: string[] = [];
  const envelopes: unknown[] = [];
  const log = monitor("api", {
    env: { NODE_ENV: "test", ...env },
    write: (line) => lines.push(line),
    transport: () => ({
      send: async (envelope) => {
        envelopes.push(envelope);
        return {};
      },
      flush: async () => true,
    }),
  });
  return { log, lines, envelopes, read: () => lines.map((line) => JSON.parse(line)) };
}

it("writes one line with known fields only", () => {
  setTestNow("2027-01-04T06:00:00+05:30");
  const { log, read, lines } = capture({ APP_RELEASE: "0123456789abcdef" });
  const id = randomUUID();
  log.info("request", {
    requestId: id,
    method: "GET",
    route: "/v1/owner/students/:id",
    status: 200,
    ms: 12,
    schoolId: id,
    role: "owner",
    ip: "2001:db8::1",
    support: false,
  });
  expect(read()[0]).toEqual({
    time: "2027-01-04T00:30:00.000Z",
    level: "info",
    service: "api",
    release: "0123456789ab",
    event: "request",
    requestId: id,
    method: "GET",
    route: "/v1/owner/students/:id",
    status: 200,
    ms: 12,
    schoolId: id,
    role: "owner",
    ip: "2001:db8::1",
    support: false,
  });

  // A mistake in the code must not become a leak.
  const names = "requestId method route code schoolId userId recordId role ip queue job".split(" ");
  for (const name of [...names, "status", "ms", "attempt", "count", "minutes", "support"])
    for (const secret of secrets) log.warn("mistake", { [name]: secret } as LogFields);
  log.warn(quoted, { route: "/v1/owner/students?q=Ravi", phone: secrets[1] } as LogFields);
  expect(read().at(-1)).toMatchObject({ event: "unnamed", route: "[removed]" });
  expect(lines.join("\n")).not.toMatch(/Ravi|99999|Bearer|hunter2|phone/);
});

it("stays off without a DSN and in tests", async () => {
  const quiet = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    const silent: Monitor[] = [
      monitor("api", { env: { NODE_ENV: "test", SENTRY_DSN: dsn } }),
      monitor("worker", { env: { NODE_ENV: "production", SENTRY_DSN: " " }, write: () => {} }),
      monitor("worker", { env: { NODE_ENV: "development" }, write: () => {} }),
    ];
    for (const log of silent) {
      log.error("job_failed", {}, new Error(quoted));
      await log.flush();
    }
    expect(quiet).not.toHaveBeenCalled();
    // Without a client, Sentry's package has nowhere to send anything.
    expect((await import("@sentry/node")).getClient()).toBeUndefined();
    const { log, lines, envelopes } = capture();
    log.error("job_failed", {}, new Error(quoted));
    await log.flush();
    expect(lines).toHaveLength(1);
    expect(envelopes).toEqual([]);
  } finally {
    quiet.mockRestore();
  }
});

it("sends exactly the summary to Sentry", async () => {
  const { log, envelopes, lines } = capture({
    SENTRY_DSN: dsn,
    APP_ENV: "staging",
    APP_RELEASE: "0123456789abcdef",
  });
  const id = randomUUID();
  const error = Object.assign(new TypeError(quoted, { cause: new RangeError(quoted) }), {
    code: "P2002",
    config: { headers: { authorization: secrets[3] } },
  });
  log.info("request", { requestId: id });
  log.warn("job_retry", { queue: "push" }, error);
  log.error(
    "request_failed",
    {
      requestId: id,
      method: "POST",
      route: "/v1/owner/payments",
      status: 500,
      schoolId: id,
      userId: id,
      recordId: id,
      ip: "192.0.2.7",
      role: "owner",
    },
    error,
  );
  log.error("queue_stuck", { queue: "whatsapp", minutes: 12 });
  await log.flush();

  // The log has all three problems, Sentry only the two that need a person.
  expect(lines).toHaveLength(4);
  const sent = envelopes as [object, [[{ type: string }, Record<string, unknown>]]][];
  const events = sent.map(([, [[head, body]]]) => ({ head, body }));
  expect(events.map(({ head }) => head.type)).toEqual(["event", "event"]);
  const place = {
    function: expect.any(String),
    filename: "packages/integrations/src/monitoring/monitoring.test.ts",
    lineno: expect.any(Number),
    colno: expect.any(Number),
    in_app: true,
  };
  const exception = { value: expect.stringMatching(/ in packages\/integrations\/src\//) };
  expect(events[0]?.body).toEqual({
    event_id: expect.stringMatching(/^[0-9a-f]{32}$/),
    timestamp: expect.any(Number),
    platform: "node",
    level: "error",
    environment: "staging",
    release: "0123456789abcdef",
    tags: {
      service: "api",
      event: "request_failed",
      requestId: id,
      method: "POST",
      route: "/v1/owner/payments",
      status: "500",
      role: "owner",
    },
    exception: {
      values: [
        { ...exception, type: "RangeError", stacktrace: { frames: expect.any(Array) } },
        {
          type: "TypeError",
          value: expect.stringMatching(/^P2002 · /),
          stacktrace: { frames: expect.arrayContaining([place]) },
        },
      ],
    },
    // All that the package adds on its own.
    contexts: {
      runtime: { name: "node", version: process.version },
      trace: { trace_id: expect.any(String), span_id: expect.any(String) },
    },
    sdk: expect.objectContaining({ name: "sentry.javascript.node" }),
  });
  expect(events[1]?.body).toMatchObject({
    message: "queue_stuck",
    fingerprint: ["queue_stuck", "", "whatsapp", ""],
    tags: { service: "api", event: "queue_stuck", queue: "whatsapp" },
  });
  const everything = JSON.stringify(envelopes);
  expect(everything).not.toMatch(/Ravi|99999|Bearer|hunter2|192\.0\.2\.7|authorization/);
  expect(everything).not.toMatch(/schoolId|userId|recordId|server_name|breadcrumbs/);
});

it("sends a repeated problem once in ten minutes and nothing that isn't ours", async () => {
  const { log, envelopes, lines } = capture({ SENTRY_DSN: dsn });
  const outage = (second: string, queue: "push" | "reports" = "push") => {
    setTestNow(`2027-01-04T06:${second}+05:30`);
    log.error("job_failed", { queue, requestId: randomUUID() }, new Error(quoted));
  };
  for (const second of ["00:00", "00:01", "05:00", "09:59"]) outage(second);
  outage("09:59", "reports");
  outage("10:00");
  await log.flush();
  expect(lines).toHaveLength(6);
  expect(envelopes).toHaveLength(3);

  // Another package, or a later version of this one, could try to report on its own.
  const sentry = await import("@sentry/node");
  expect(sentry.getClient()?.getOptions().dsn).toBe(dsn);
  sentry.setUser({ id: secrets[1] });
  sentry.addBreadcrumb({ message: quoted });
  sentry.captureException(new Error(quoted));
  sentry.captureMessage(quoted);
  await log.flush();
  expect(envelopes).toHaveLength(3);
  expect(JSON.stringify(envelopes)).not.toMatch(/Ravi|99999/);
});

it("sends a test error when somebody asks for it", async () => {
  const { log, read, envelopes } = capture({ SENTRY_DSN: dsn });
  const before = process.listeners("uncaughtException");
  reportCrashes(log);
  try {
    process.emit("SIGUSR2");
    await log.flush();
    expect(read()).toMatchObject([{ level: "error", event: "test_report" }]);
    expect(envelopes).toHaveLength(1);
  } finally {
    process.removeAllListeners("SIGUSR2");
    for (const listener of process.listeners("uncaughtException"))
      if (!before.includes(listener)) process.removeListener("uncaughtException", listener);
  }
});
