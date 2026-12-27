import { randomUUID } from "node:crypto";
import * as db from "@ds/db";
import { monitor } from "@ds/integrations/monitoring";
import { jobQueueSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { beforeEach, expect, it, vi } from "vitest";
import { adminFixture } from "../modules/admin/fixtures.js";
import { classroom } from "../modules/trainer/fixtures.js";
import { checkQueues } from "../queue-watch.js";
import { AppError } from "./errors.js";

const lines: string[] = [];
const log = monitor("api", { write: (line) => lines.push(line) });
const school = classroom({ monitor: log });
const { app, call, schoolId } = school;
const support = adminFixture({ monitor: log });
const secret = "Ravi Kumar +919999912345 hunter2";
type Line = Record<string, unknown> & { error?: { type: string; code?: string } };
const read = () => lines.map((line) => JSON.parse(line) as Line);

app.get("/v1/owner/test-crash", { config: { roles: ["owner"] } }, async () => {
  throw new TypeError(secret, { cause: Object.assign(new Error(secret), { code: "ECONNRESET" }) });
});
app.get("/v1/owner/test-storage", { config: { roles: ["owner"] } }, async () => {
  const cause = Object.assign(new Error(secret), { name: "AccessDenied" });
  throw new AppError(503, "SERVICE_UNAVAILABLE", "Try again later.", { cause });
});
app.get("/v1/owner/test-isolation", { config: { roles: ["owner"] } }, (req) =>
  req.withSchool((tx) =>
    tx.student.create({
      data: {
        schoolId: randomUUID(),
        name: secret,
        phoneE164: "+919999912345",
        dob: new Date("2000-01-01T00:00:00Z"),
      },
    }),
  ),
);
beforeEach(() => {
  lines.length = 0;
});

it("writes one line per request without private data", async () => {
  const { studentId, token } = await school.enroll(1, "Ravi Kumar");
  lines.length = 0;
  const search = await call("GET", "students?q=Ravi%20Kumar&status=active");
  expect(search.json().items).toHaveLength(1);
  const profile = await call("GET", `students/${studentId}`);
  expect(profile.body).toContain("Ravi Kumar");
  await call("GET", `students/${randomUUID()}`);
  const [first, second, third] = read();
  expect(first).toEqual({
    time: now().toISOString(),
    level: "info",
    service: "api",
    event: "request",
    requestId: search.headers["x-request-id"],
    method: "GET",
    route: "/v1/owner/students",
    schoolId,
    userId: expect.any(String),
    role: "owner",
    ip: "127.0.0.1",
    status: 200,
    ms: expect.any(Number),
  });
  expect(second).toMatchObject({ route: "/v1/owner/students/:id", recordId: studentId });
  expect(third).toMatchObject({ status: 404, code: "NOT_FOUND" });
  expect(new Set(read().map((line) => line.requestId)).size).toBe(3);

  lines.length = 0;
  const headers = { "x-app-version": "0.2.0", "x-request-id": secret };
  const login = { login: "+919999912345", password: "hunter2-password", platform: "android" };
  await app.inject({ method: "POST", url: "/v1/auth/login", headers, payload: login });
  await app.inject({ url: "/v1/owner/students?q=Ravi", headers });
  await app.inject({
    url: "/v1/owner/students?q=Ravi",
    headers: { ...headers, authorization: `Bearer ${token}` },
  });
  await app.inject({ url: "/v1/Ravi/9999912345", headers });
  await call("POST", "holidays", { date: "Ravi", reason: secret });
  expect(read().map(({ status, code, route, userId }) => [status, code, route, !!userId])).toEqual([
    [401, "INVALID_CREDENTIALS", "/v1/auth/login", false],
    [401, "UNAUTHENTICATED", "/v1/owner/students", false],
    [403, "FORBIDDEN", "/v1/owner/students", false],
    [404, undefined, undefined, false],
    [400, "INVALID_INPUT", "/v1/owner/holidays", true],
  ]);
  // A number from outside is ignored, not repeated.
  for (const { requestId } of read()) expect(requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/);
  // Docker asks for the health all day. Only a problem is worth a line.
  lines.length = 0;
  expect((await app.inject({ url: "/health" })).statusCode).toBe(200);
  expect(lines).toEqual([]);

  // An admin who looks at a school is named as such.
  const reason = "Checking the log";
  const view = await support.call("POST", `schools/${schoolId}/support`, { reason });
  lines.length = 0;
  await support.call("GET", `support/${view.json().id}/owner/students/${studentId}`);
  expect(read()).toMatchObject([
    { support: true, userId: support.admin.id, schoolId, recordId: studentId, status: 200 },
  ]);
  expect(lines.join()).not.toMatch(/Ravi|99999|hunter2|Bearer|eyJ/);
});

it("reports a failure with its real cause and nothing private", async () => {
  const answers = [
    await call("GET", "test-crash"),
    await call("GET", "test-storage"),
    await call("GET", "test-isolation"),
  ];
  expect(answers.map((answer) => answer.json().error.code)).toEqual([
    "INTERNAL_ERROR",
    "SERVICE_UNAVAILABLE",
    "FORBIDDEN",
  ]);
  const errors = read().filter((line) => line.level === "error");
  expect(errors).toMatchObject([
    {
      event: "request_failed",
      requestId: answers[0]?.headers["x-request-id"],
      route: "/v1/owner/test-crash",
      status: 500,
      error: {
        type: "TypeError",
        places: expect.arrayContaining([
          expect.objectContaining({ file: "apps/api/src/plugins/request-log.test.ts" }),
        ]),
        cause: { code: "ECONNRESET" },
      },
    },
    { status: 503, code: "SERVICE_UNAVAILABLE", error: { type: "AccessDenied" } },
    // Row security refused a write. That is always a bug of ours.
    { status: 403, code: "FORBIDDEN", error: { code: expect.stringContaining("42501") } },
  ]);
  // The client learns nothing about the cause.
  for (const { body } of [...answers, { body: lines.join() }])
    expect(body).not.toMatch(/Ravi|99999|hunter2|AccessDenied","message/);

  // A refusal that the client caused is not reported.
  lines.length = 0;
  await call("GET", `students/${randomUUID()}`);
  expect(read().map((line) => line.level)).toEqual(["info"]);
});

it("says why the health check fails", async () => {
  vi.spyOn(db, "createDatabaseHealthProbe").mockReturnValueOnce({
    check: async () => {
      throw Object.assign(new Error(secret), { code: "ECONNREFUSED" });
    },
    close: async () => {},
  });
  const broken = (await import("../server.js")).buildApp({ monitor: log });
  try {
    expect((await broken.inject({ url: "/health" })).statusCode).toBe(503);
    expect(read()).toMatchObject([
      { level: "warn", event: "unhealthy", error: { code: "ECONNREFUSED" } },
      { event: "request", route: "/health", status: 503 },
    ]);
  } finally {
    vi.restoreAllMocks();
    await broken.close();
  }
});

it("reports a queue that nobody works on", async () => {
  const waiting = (minutes: Partial<Record<string, number>>) => ({
    oldestWaiting: async (queue: string) =>
      minutes[queue] === undefined ? null : new Date(+now() - minutes[queue] * 60_000),
  });
  await checkQueues(waiting({ push: 9, reports: 0 }), log);
  expect(lines).toEqual([]);
  await checkQueues(waiting({ push: 10, whatsapp: 75 }), log);
  expect(read()).toMatchObject([
    { level: "error", event: "queue_stuck", queue: "whatsapp", minutes: 75 },
    { level: "error", event: "queue_stuck", queue: "push", minutes: 10 },
  ]);
  expect(jobQueueSchema.options).toHaveLength(5);
});
