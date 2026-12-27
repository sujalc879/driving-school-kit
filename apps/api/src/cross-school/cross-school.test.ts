import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withPlatform } from "@ds/db";
import { monitor } from "@ds/integrations/monitoring";
import { setTestNow } from "@ds/shared/time";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { startSession } from "../modules/auth/session.js";
import { AppError } from "../plugins/errors.js";
import { buildApp } from "../server.js";
import { findLeaks } from "./audit.js";
import { publicAddresses, type Requests, requests } from "./requests.js";

const lines: string[] = [];
const jobs: { schoolId: string }[] = [];
const publish = async (job: { schoolId: string }) => void jobs.push(job);
const options = { publish, monitor: monitor("api", { write: (line) => lines.push(line) }) };
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "cross-school-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  setTestNow("2027-01-04T06:00:00+05:30");
});
afterAll(async () => {
  setTestNow(null);
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});
beforeEach(() => {
  lines.length = 0;
  jobs.length = 0;
});

async function audit(app: FastifyInstance, only: Partial<Parameters<typeof findLeaks>[0]> = {}) {
  // Thousands of requests in one frozen minute. The limit has its own tests.
  vi.spyOn(app.authState, "limit").mockResolvedValue();
  const token = await withPlatform(async (tx) => {
    const email = `admin-${randomUUID()}@example.test`;
    const user = await tx.user.create({
      data: { role: "admin", name: "Test Support", email, passwordHash: randomUUID() },
    });
    return (await startSession(tx, app.authCrypto, user, "web")).accessToken;
  });
  const admin = { "x-app-version": "0.2.0", authorization: `Bearer ${token}` };
  return findLeaks({ app, requests, publicAddresses, admin, jobs, ...only });
}

/** What the router itself serves, read from the tree that it prints. */
function routerAddresses(app: FastifyInstance) {
  const path: string[] = [];
  return app
    .printRoutes({ commonPrefix: false })
    .split("\n")
    .flatMap((line) => {
      const [, indent = "", part = "", methods = ""] =
        /^(.*?)[├└]── (\S+)(?: \((.+)\))?$/.exec(line) ?? [];
      if (!part) return [];
      path.splice(indent.length / 4, path.length, part);
      const allowed = methods.split(", ").filter((method) => method && method !== "HEAD");
      // The tree prints "/*" without its slash.
      const url = path.join("").replace(/([^/])\*$/, "$1/*");
      return allowed.map((method) => `${method} ${url}`);
    });
}

it("never lets one school reach another", async () => {
  const app = buildApp(options);
  try {
    await app.ready();
    const recorded = app.endpoints.map(({ method, url }) => `${method} ${url}`);
    expect(recorded.sort()).toEqual(routerAddresses(app).sort());
    expect(recorded.length).toBeGreaterThan(100);

    const { problems, checked, traces } = await audit(app);
    expect(problems).toEqual([]);
    expect(checked).toBe(recorded.length);

    // The same requests filled the log. It may name records, never people, phones or tokens.
    expect(lines.length).toBeGreaterThan(1000);
    const uuid = /^[0-9a-f-]{36}$/;
    const secrets = ["first-password", "second-password", "ExponentPushToken", "Bearer", "eyJ"];
    const banned = [...traces.filter((trace) => !uuid.test(trace)), ...secrets, "[removed]"];
    expect(lines.filter((line) => banned.some((text) => line.includes(text)))).toEqual([]);
    expect(lines.filter((line) => line.includes('"level":"error"'))).toEqual([]);
  } finally {
    await app.close();
  }
}, 120_000);

it("notices a leak and a missing sample", async () => {
  const app = buildApp(options);
  const owner = { roles: ["owner" as const] };
  const params = z.strictObject({ id: z.uuid() });
  const none = z.strictObject({});
  const byId = { config: owner, schema: { params, querystring: none } };
  const read = (id: string) =>
    withPlatform((tx) => tx.student.findUnique({ where: { id }, include: { school: true } }));
  const given = (req: { params: unknown }) => (req.params as { id: string }).id;
  const gone = () => new AppError(404, "NOT_FOUND", "This record does not exist");
  const replies = new Map<string, unknown>();

  // Everything here is wrong on purpose, except for the first.
  app.get("/v1/owner/test-good/:id", byId, (req) =>
    req.withSchool((tx) => tx.student.findUniqueOrThrow({ where: { id: given(req) } })),
  );
  app.get("/v1/owner/test-leak/:id", byId, async (req) => {
    const student = await read(given(req));
    if (!student) throw gone();
    return { name: student.name };
  });
  app.get("/v1/owner/test-hint/:id", byId, async (req) => {
    const student = await read(given(req));
    if (!student) throw gone();
    if (student.schoolId !== req.session.schoolId)
      throw new AppError(403, "FORBIDDEN", "Another school");
    return { id: student.id };
  });
  app.post("/v1/owner/test-write/:id", byId, async (req) => {
    const id = given(req);
    const { count } = await withPlatform((tx) =>
      tx.student.updateMany({ where: { id }, data: { address: "Changed" } }),
    );
    if (!count) throw gone();
    return {};
  });
  app.post("/v1/owner/test-job/:id", byId, async (req) => {
    const student = await read(given(req));
    if (!student) throw gone();
    await publish(student);
    return {};
  });
  app.get("/v1/owner/test-list", { config: owner, schema: { querystring: none } }, () =>
    withPlatform((tx) => tx.school.findMany({ orderBy: { createdAt: "desc" }, take: 100 })),
  );
  const bySchool = { querystring: z.strictObject({ schoolId: z.uuid() }) };
  app.get("/v1/owner/test-school", { config: owner, schema: bySchool }, (req) => {
    const { schoolId: id } = bySchool.querystring.parse(req.query);
    return withPlatform((tx) => tx.school.findUnique({ where: { id } }));
  });
  const body = z.strictObject({ clientRequestId: z.uuid(), trainerId: z.uuid().optional() });
  app.post(
    "/v1/owner/test-replay",
    { config: owner, schema: { body, querystring: none } },
    async (req) => {
      const { clientRequestId } = body.parse(req.body);
      const earlier = replies.get(clientRequestId);
      replies.set(clientRequestId, earlier ?? { school: req.session.schoolId });
      return replies.get(clientRequestId);
    },
  );
  app.get("/v1/trainer/test-money", { config: { roles: ["trainer"] } }, async () => ({
    feePaise: 500_000,
  }));
  app.get("/v1/owner/test-forgotten", { config: owner }, async () => ({}));
  app.get("/v1/test-open", { config: { authFlow: true } }, async () => ({}));
  app.get("/v1/owner/test-mixed", { config: { roles: ["owner", "admin"] } }, async () => ({}));

  const student: Requests[string] = (w) => ({ params: { id: w.paid.studentId } });
  const samples: Requests = {
    "GET /v1/owner/test-good/:id": student,
    "GET /v1/owner/test-leak/:id": student,
    "GET /v1/owner/test-hint/:id": student,
    "POST /v1/owner/test-write/:id": student,
    "POST /v1/owner/test-job/:id": student,
    "GET /v1/owner/test-list": () => ({}),
    "GET /v1/owner/test-school": (w) => ({ query: { schoolId: w.schoolId } }),
    "POST /v1/owner/test-replay": () => ({ body: { clientRequestId: randomUUID() } }),
    "GET /v1/trainer/test-money": () => ({}),
    "GET /v1/owner/test-removed": () => ({}),
  };
  try {
    await app.ready();
    const endpoints = app.endpoints.filter(({ url }) => url.includes("/test-"));
    const { problems } = await audit(app, {
      requests: samples,
      publicAddresses: new Set(),
      endpoints,
    });
    const about = (key: string) =>
      problems.filter((one) => one.startsWith(`${key}: `)).map((one) => one.slice(key.length + 2));
    const support = "GET /v1/admin/support/:viewId/owner/";

    expect(about("GET /v1/owner/test-good/:id")).toEqual([]);
    expect(about(`${support}test-good/:id`)).toEqual([]);
    for (const key of ["GET /v1/owner/test-leak/:id", `${support}test-leak/:id`])
      expect(about(key), key).toEqual([
        "accepts a complete request with another school's records (200)",
        "accepts params.id of another school (200)",
        "params.id of another school answers 200, an unknown one differently",
        "shows data of another school for its params.id",
        "shows data of another school for its records",
      ]);
    expect(about("GET /v1/owner/test-hint/:id")).toEqual([
      "params.id of another school answers 403, an unknown one differently",
    ]);
    expect(about("POST /v1/owner/test-write/:id")).toContain("changes records of another school");
    expect(problems).toContain("A job was added for another school");
    for (const key of ["GET /v1/owner/test-list", `${support}test-list`])
      expect(about(key), key).toContain("shows data of another school");
    expect(about("GET /v1/owner/test-school")).toEqual(
      expect.arrayContaining([
        "accepts a schoolId (200)",
        "shows data of another school for its query.schoolId",
      ]),
    );
    expect(about("POST /v1/owner/test-replay")).toEqual([
      "answers with the result of another school's request",
      "its sample request has no body.trainerId",
    ]);
    expect(about("GET /v1/trainer/test-money")).toContain("shows money to a trainer");
    expect(about("GET /v1/owner/test-forgotten")).toEqual([
      "has no sample request. Add it to cross-school/requests.ts",
    ]);
    expect(about("GET /v1/test-open")).toEqual([
      "is open to everybody and not on the list of public ones",
    ]);
    expect(about("GET /v1/owner/test-mixed")).toContain("mixes admins with schools");
    expect(about("GET /v1/owner/test-removed")).toEqual(["is listed but no longer exists"]);
  } finally {
    await app.close();
  }
}, 60_000);
