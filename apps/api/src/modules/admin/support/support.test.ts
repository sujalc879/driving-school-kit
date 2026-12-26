import { randomUUID } from "node:crypto";
import { withPlatform, withSchool } from "@ds/db";
import { makePhone, makeWhatsapp, schoolDigest } from "@ds/db/test";
import { supportViewSchema } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { beforeAll, expect, it } from "vitest";
import { classroom } from "../../trainer/fixtures.js";
import { adminFixture } from "../fixtures.js";

const { app, admin, call, signIn } = adminFixture();
// Plugins load when the app becomes ready, so this sees every route it will have.
const routes: { method: string; url: string }[] = [];
app.addHook("onRoute", ({ method, url }) => {
  for (const one of [method].flat()) if (one !== "HEAD") routes.push({ method: one, url });
});
// A read route with a bug. It must not be able to change a school through the support view.
const buggy = "/v1/owner/test-writes";
app.get(buggy, { config: { roles: ["owner"] } }, (req) =>
  req.withSchool(async (tx) => {
    await tx.school.updateMany({ data: { address: "Changed by a read" } });
    return { ok: true };
  }),
);

const school = classroom();
const other = classroom();
const start = "2027-01-04T06:00:00+05:30";
/** One real address for every owner route that reads. */
let samples: Record<string, string>;
let secrets: string[];

async function open(schoolId = school.schoolId, bearer = admin.token) {
  const reason = "Owner asked about a receipt";
  const response = await call("POST", `schools/${schoolId}/support`, { reason }, bearer);
  expect(response.statusCode).toBe(201);
  return supportViewSchema.parse(response.json());
}
const look = (viewId: string, path: string, bearer = admin.token) =>
  call("GET", `support/${viewId}/owner/${path}`, undefined, bearer);
const code = (response: Awaited<ReturnType<typeof call>>) => response.json().error?.code;

beforeAll(async () => {
  await app.ready();
  const { schoolId } = school;
  const ravi = await school.enroll();
  const { enrollmentId, studentId, trainerId, sessions, admission } = ravi;
  const paid = await school.call("POST", "payments", {
    enrollmentId,
    clientRequestId: randomUUID(),
    amountPaise: 12_345,
    mode: "upi",
    upiRef: "UPI-REF-1",
    paidOn: "2027-01-04",
  });
  const { paymentId, originalFileId } = paid.json();
  expect(
    (await school.call("POST", "holidays", { date: "2027-01-20", reason: "Fair" })).statusCode,
  ).toBe(201);
  const exported = await school.call("POST", "fee-reports/exports", {
    view: "monthly",
    period: "2027-01",
    format: "pdf",
    clientRequestId: randomUUID(),
  });
  const exportId = exported.json().id;
  const { courseId } = admission;
  const mark = (name: string) => `stored-secret-${name}-${randomUUID()}`;
  const hex = () => (randomUUID() + randomUUID()).replaceAll("-", "").slice(0, 64).padEnd(64, "0");
  const kept = {
    password: mark("password"),
    refresh: mark("refresh"),
    push: `ExponentPushToken[${mark("push")}]`,
    token: `v1.${mark("token")}`,
    input: `v1.${mark("input")}`,
    payload: `v1.${mark("payload")}`,
    ticket: mark("ticket"),
    state: hex(),
    digest: hex(),
    recipient: hex(),
  };
  await withSchool(schoolId, async (tx) => {
    const account = await makeWhatsapp(tx, schoolId, now(), { businessTokenEnc: kept.token });
    const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
    await tx.whatsappAttempt.create({
      data: {
        schoolId,
        ownerId: owner.id,
        sessionId: randomUUID(),
        clientRequestId: randomUUID(),
        kind: "signup",
        stage: "submitted",
        stateHash: kept.state,
        inputDigest: kept.digest,
        inputEnc: kept.input,
        createdAt: now(),
        expiresAt: new Date(+now() + 1_800_000),
      },
    });
    await tx.whatsappCallback.create({
      data: {
        schoolId,
        accountId: account.id,
        generationId: account.generationId ?? "",
        eventKey: "event",
        kind: "message",
        payloadEnc: kept.payload,
      },
    });
    const phone = await makePhone(tx, { schoolId, userId: trainerId }, now(), kept.push);
    await tx.authSession.update({
      where: { id: phone.sessionId ?? "" },
      data: { refreshHash: kept.refresh },
    });
    await tx.user.update({ where: { id: trainerId }, data: { passwordHash: kept.password } });
    await tx.message.updateMany({ data: { recipientDigest: kept.recipient } });
    const event = await tx.pushEvent.findFirstOrThrow();
    await tx.pushEvent.update({
      where: { id: event.id },
      data: {
        status: "recorded",
        recordedAt: now(),
        tickets: [{ deviceId: phone.id, ticket: kept.ticket }],
      },
    });
  });
  const totp = `${mark("totp")}`;
  await withPlatform((tx) =>
    tx.user.update({ where: { id: admin.id }, data: { totpSecretEnc: totp } }),
  );
  secrets = [...Object.values(kept), totp];
  const slots = new URLSearchParams({ trainerId, courseId, startDate: "2027-01-05" });
  samples = {
    access: "access",
    collections: "collections",
    courses: "courses",
    "courses/:id": `courses/${courseId}`,
    "enrollments/:id/checklist": `enrollments/${enrollmentId}/checklist`,
    "enrollments/:id/payments": `enrollments/${enrollmentId}/payments`,
    "fee-reports": "fee-reports?view=monthly&period=2027-01",
    "fee-reports/exports/:id": `fee-reports/exports/${exportId}`,
    "fee-reports/exports/:id/download": `fee-reports/exports/${exportId}/download`,
    "free-slots": `free-slots?${slots}`,
    holidays: "holidays",
    "receipt-files/:id/download": `receipt-files/${originalFileId}/download`,
    schedule: "schedule?date=2027-01-04&view=week",
    "schedule/needs-attention": "schedule/needs-attention",
    "school-profile": "school-profile",
    "sessions/:id/free-slots": `sessions/${sessions[0]?.id}/free-slots?mode=move&date=2027-01-05`,
    settings: "settings",
    "settings/logo": "settings/logo",
    students: "students",
    "students/:id": `students/${studentId}`,
    "students/:id/messages": `students/${studentId}/messages`,
    trainers: "trainers",
    whatsapp: "whatsapp",
    "whatsapp/failures": "whatsapp/failures",
    "whatsapp/receipts": `whatsapp/receipts?paymentIds=${paymentId}`,
  };
});

it("serves every owner read and refuses every write", async () => {
  const owned = routes.filter(({ url }) => url.startsWith("/v1/owner/") && url !== buggy);
  const reads = owned.filter((r) => r.method === "GET").map((r) => r.url.slice(10));
  // A new owner route has to be added here before it can go out.
  expect(reads.sort()).toEqual(Object.keys(samples).sort());

  const { id } = await open();
  const before = await schoolDigest(school.schoolId);
  const neighbour = await schoolDigest(other.schoolId);
  const answered: Record<string, number> = {};
  for (const [route, path] of Object.entries(samples)) {
    const owner = await school.call("GET", path);
    const support = await look(id, path);
    expect(support.headers["cache-control"], route).toBe("private, no-store");
    answered[route] = support.statusCode;
    // Only the person who asked for an export can download it.
    if (route === "fee-reports/exports/:id/download") continue;
    expect(support.statusCode, route).toBe(owner.statusCode);
    const seen = owner.json();
    expect(support.json(), route).toEqual("readOnly" in seen ? { ...seen, readOnly: true } : seen);
  }
  // The logo, the receipt PDF and the export file don't exist yet. Everything else does.
  expect(Object.entries(answered).filter(([, status]) => status !== 200)).toEqual([
    ["fee-reports/exports/:id/download", 404],
    ["receipt-files/:id/download", 409],
    ["settings/logo", 404],
  ]);
  for (const path of ["settings", "school-profile", "access", "whatsapp"])
    expect((await look(id, path)).json().readOnly, path).toBe(true);

  const writes = owned.filter((r) => r.method !== "GET");
  expect(writes.length).toBeGreaterThan(20);
  for (const { method, url } of writes) {
    const path = `support/${id}/owner/${url.slice(10).replace(":id", randomUUID())}`;
    const refused = await call(method as "POST", path, {});
    expect(refused.statusCode, `${method} ${url}`).toBe(403);
    expect(code(refused), `${method} ${url}`).toBe("SUPPORT_READ_ONLY");
  }
  // Nothing else answers there, and the owner's own address refuses an admin.
  expect((await call("GET", `support/${id}/trainer/today`)).statusCode).toBe(404);
  expect((await call("GET", `support/${id}`)).statusCode).toBe(404);
  const direct = { "x-app-version": "0.2.0", authorization: `Bearer ${admin.token}` };
  for (const method of ["GET", "PATCH"] as const) {
    const payload = method === "PATCH" ? { name: "Changed" } : undefined;
    const response = await app.inject({
      method,
      url: "/v1/owner/settings",
      headers: direct,
      payload,
    });
    expect(response.statusCode).toBe(403);
  }

  // PostgreSQL stops a read route that tries to write.
  const stopped = await look(id, "test-writes");
  expect(stopped.statusCode).toBe(403);
  expect(await schoolDigest(school.schoolId)).toEqual(before);
  expect(await schoolDigest(other.schoolId)).toEqual(neighbour);
  // The same route does write for the owner, so the check above means something.
  expect((await app.inject({ url: buggy, headers: await ownerHeaders() })).statusCode).toBe(200);
  expect(await schoolDigest(school.schoolId)).not.toEqual(before);
});

async function ownerHeaders() {
  const session = await withSchool(school.schoolId, (tx) =>
    tx.authSession.findFirstOrThrow({ where: { user: { role: "owner" } } }),
  );
  const token = await app.authCrypto.access({
    role: "owner",
    schoolId: school.schoolId,
    userId: session.userId,
    sessionId: session.id,
    platform: session.platform,
  });
  return { "x-app-version": "0.2.0", authorization: `Bearer ${token}` };
}

it("shows one school at a time", async () => {
  const mine = await open(other.schoolId);
  for (const [route, path] of Object.entries(samples)) {
    const response = await look(mine.id, path);
    // An ID of the first school finds nothing here, and a list has none of its rows.
    if (route.includes(":id") || route === "free-slots" || route === "whatsapp/receipts")
      expect(response.statusCode, route).toBe(404);
    expect(response.body, route).not.toMatch(/Ravi|12345|UPI-REF-1/);
    expect(response.body, route).not.toContain(school.schoolId);
  }
  expect((await look(mine.id, "school-profile")).json().name).toBe(other.schoolId);
  for (const extra of [`schoolId=${school.schoolId}`, `school_id=${school.schoolId}`])
    expect((await look(mine.id, `settings?${extra}`)).statusCode).toBe(400);
});

it("ends a support view on time, on leaving and on sign-out", async () => {
  const browser = await signIn(admin.id);
  const identity = await app.authCrypto.readAccess(browser.token);
  if (!identity) throw Error("Missing session");
  const { sessionId } = identity;
  /** The browser renews its access token every 15 minutes within the same sign-in. */
  const fresh = () => app.authCrypto.access(identity);
  const view = await open(school.schoolId, browser.token);
  expect(view).toMatchObject({
    schoolName: school.schoolId,
    expiresAt: new Date(Date.parse(start) + 1_800_000).toISOString(),
  });
  try {
    setTestNow("2027-01-04T06:29:59.999+05:30");
    expect((await look(view.id, "settings", await fresh())).statusCode).toBe(200);
    setTestNow("2027-01-04T06:30:00+05:30");
    const late = await look(view.id, "settings", await fresh());
    expect(late.statusCode).toBe(403);
    expect(late.json().error).toMatchObject({
      code: "SUPPORT_VIEW_ENDED",
      message: "The support view ended. Open it again.",
    });
    // Leaving a view that ran out is fine and adds nothing.
    const token = await fresh();
    expect((await call("DELETE", `support/${view.id}`, undefined, token)).statusCode).toBe(204);

    const second = await open(school.schoolId, token);
    expect((await look(second.id, "settings", token)).statusCode).toBe(200);
    const leave = () => call("DELETE", `support/${second.id}`, undefined, token);
    // Several screens load at once. That also opens enough connections for a real race next.
    const loaded = Array.from({ length: 6 }, () => look(second.id, "settings", token));
    expect((await Promise.all(loaded)).map((r) => r.statusCode)).toEqual(Array(6).fill(200));
    // An impatient admin, or a retry on a slow network. The log below has one entry for it.
    const left = await Promise.all(Array.from({ length: 6 }, leave));
    expect(left.map((r) => r.statusCode)).toEqual(Array(6).fill(204));
    expect(code(await look(second.id, "settings", token))).toBe("SUPPORT_VIEW_ENDED");

    const third = await open(school.schoolId, token);
    const logout = await app.inject({
      method: "POST",
      url: "/v1/admin/auth/logout",
      headers: {
        "x-app-version": "0.2.0",
        origin: "http://localhost:8081",
        cookie: `ds_admin_refresh=${browser.refreshToken}`,
      },
      payload: {},
    });
    expect(logout.statusCode).toBe(204);
    expect((await look(third.id, "settings", token)).statusCode).toBe(401);
    // Signing in again does not bring the old view back.
    const again = await signIn(admin.id);
    expect(code(await look(third.id, "settings", again.token))).toBe("SUPPORT_VIEW_ENDED");

    // Who, when and why is on record, and the binding to the sign-in is not a secret either.
    const entries = await withSchool(school.schoolId, (tx) =>
      tx.auditLog.findMany({
        where: { entity: "support_view", entityId: { in: [view.id, second.id, third.id] } },
        orderBy: [{ at: "asc" }, { action: "desc" }],
      }),
    );
    expect(entries.map((e) => [e.entityId, e.action]).sort()).toEqual(
      [
        [view.id, "start"],
        [second.id, "start"],
        [second.id, "end"],
        [third.id, "start"],
      ].sort(),
    );
    expect(entries[0]).toMatchObject({
      id: view.id,
      actorId: admin.id,
      before: sessionId,
      after: { reason: "Owner asked about a receipt", expiresAt: view.expiresAt },
      at: new Date(start),
    });
    const found = await call(
      "GET",
      `audit?entity=support_view&entityId=${second.id}`,
      undefined,
      again.token,
    );
    expect(found.json().items).toHaveLength(2);
    expect(found.body).not.toContain(sessionId);
  } finally {
    setTestNow(start);
  }
});

it("belongs to one admin on one sign-in, and needs a reason", async () => {
  const view = await open();
  const colleague = await signIn();
  const secondBrowser = await signIn(admin.id);
  for (const { token } of [colleague, secondBrowser]) {
    expect(code(await look(view.id, "settings", token))).toBe("SUPPORT_VIEW_ENDED");
    expect((await call("DELETE", `support/${view.id}`, undefined, token)).statusCode).toBe(404);
  }
  const ravi = await school.enroll();
  const owner = (await ownerHeaders()).authorization.slice(7);
  for (const token of [ravi.token, owner]) {
    expect((await look(view.id, "settings", token)).statusCode).toBe(403);
    const reason = "I am an owner";
    const path = `schools/${school.schoolId}/support`;
    expect((await call("POST", path, { reason }, token)).statusCode).toBe(403);
    expect((await call("DELETE", `support/${view.id}`, undefined, token)).statusCode).toBe(403);
  }
  expect((await look(view.id, "settings", "")).statusCode).toBe(401);
  const outdated = await app.inject({
    url: `/v1/admin/support/${view.id}/owner/settings`,
    headers: { authorization: `Bearer ${admin.token}`, "x-app-version": "invalid" },
  });
  expect(outdated.statusCode).toBe(426);
  // Another audit entry, even one by the same admin, opens nothing.
  const entry = await withPlatform((tx) =>
    tx.auditLog.create({
      data: {
        schoolId: school.schoolId,
        actorId: admin.id,
        entity: "school",
        entityId: school.schoolId,
        action: "update",
        at: now(),
      },
    }),
  );
  for (const id of [entry.id, randomUUID(), "not-a-uuid", "*"])
    expect(code(await look(id, "settings")), id).toBe("SUPPORT_VIEW_ENDED");
  expect((await look(view.id, "settings")).statusCode).toBe(200);

  const path = `schools/${school.schoolId}/support`;
  for (const body of [
    {},
    { reason: "" },
    { reason: "   ab   " },
    { reason: "x".repeat(201) },
    { reason: "A good reason", schoolId: other.schoolId },
  ])
    expect((await call("POST", path, body)).statusCode, JSON.stringify(body)).toBe(400);
  const reason = "Looking for a school";
  expect((await call("POST", `schools/${randomUUID()}/support`, { reason })).statusCode).toBe(404);
});

it("never returns a stored secret to an admin", async () => {
  const { schoolId } = school;
  const paths: Record<string, string[]> = {
    schools: ["schools?limit=100"],
    "schools/:id": [`schools/${schoolId}`],
    messages: [`messages?limit=100&schoolId=${schoolId}`],
    jobs: ["jobs"],
    templates: ["templates"],
    audit: [`audit?limit=100&schoolId=${schoolId}`, `audit?limit=100&actorId=${admin.id}`],
  };
  const reads = routes
    .filter((r) => r.method === "GET" && /^\/v1\/admin\/(?!support)/.test(r.url))
    .map((r) => r.url.slice(10));
  // A new admin route has to be added here before it can go out.
  expect(reads.sort()).toEqual(Object.keys(paths).sort());
  const { id } = await open();
  const answers = [
    ...(await Promise.all(
      Object.values(paths)
        .flat()
        .map((path) => call("GET", path)),
    )),
    ...(await Promise.all(Object.values(samples).map((path) => look(id, path)))),
  ];
  expect(secrets).toHaveLength(11);
  for (const answer of answers) {
    for (const secret of secrets) expect(answer.body).not.toContain(secret);
    expect(answer.body).not.toMatch(/ExponentPushToken|\bv1\.\w|\$argon2|passwordHash|TokenEnc/);
  }
  expect(answers.filter((answer) => answer.statusCode === 200).length).toBeGreaterThan(25);
});
