import { randomInt, randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { makeSignup, makeWhatsapp } from "@ds/db/test";
import { openWhatsapp } from "@ds/integrations/whatsapp";
import {
  type Connect,
  challengeSchema,
  fakeSignup,
  signupAttemptSchema,
  whatsappStateSchema,
} from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Publish } from "../../../plugins/after-commit.js";
import { startSession } from "../../auth/session.js";
import { fixture } from "../fixtures.js";

const start = "2027-01-04T06:00:00+05:30";
const publish = vi.fn<Publish>(async () => {});
const a = fixture({ publish });
const b = fixture({ publish });
type School = typeof a;
beforeEach(() => publish.mockClear());
afterEach(() => setTestNow(start));

const signIn = async ({ app, schoolId }: School) =>
  withSchool(schoolId, async (tx) => {
    const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
    return (await startSession(tx, app.authCrypto, owner, "web")).accessToken;
  });
/** Sign the owner in on the web and return a caller that keeps that session fresh. */
async function browser(school: School) {
  const { authCrypto } = school.app;
  const accessToken = await signIn(school);
  const identity = await authCrypto.readAccess(accessToken);
  if (!identity) throw Error();
  return async (path: string, payload: object, origin: string | null = "http://localhost:8081") =>
    school.app.inject({
      method: "POST",
      url: `/v1/owner/whatsapp/${path}`,
      headers: {
        "x-app-version": "0.2.0",
        authorization: `Bearer ${await authCrypto.access(identity)}`,
        ...(origin ? { origin } : {}),
      },
      payload,
    });
}
const request = () => ({ clientRequestId: randomUUID() });
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;
const state = async (school: School, bearer?: string) =>
  whatsappStateSchema.parse((await school.call("GET", "whatsapp", undefined, bearer)).json());
const attempt = (school: School, id: string) =>
  withSchool(school.schoolId, (tx) => tx.whatsappAttempt.findUniqueOrThrow({ where: { id } }));
async function signup(
  web: Awaited<ReturnType<typeof browser>>,
  mode: Connect["mode"] = "coexistence",
) {
  const created = await web("signup", request());
  expect(created.statusCode).toBe(201);
  const { attemptId, state } = signupAttemptSchema.parse(created.json());
  return { attemptId, state, mode, ...fakeSignup(attemptId, mode) };
}

it("starts one sign-up per owner browser and accepts its result once", async () => {
  const web = await browser(a);
  expect((await a.call("POST", "whatsapp/signup", request())).statusCode).toBe(403);
  expect((await web("signup", request(), null)).statusCode).toBe(403);
  expect((await web("signup", request(), "https://evil.example")).statusCode).toBe(403);

  const input = request();
  const [one, two] = await Promise.all([web("signup", input), web("signup", input)]);
  expect([one.statusCode, two.statusCode].sort()).toEqual([200, 201]);
  expect(two.json()).toEqual(one.json());
  expect(one.headers["cache-control"]).toBe("private, no-store");
  const first = signupAttemptSchema.parse(one.json());
  expect(first).toMatchObject({ appId: "0", configId: "0", expiresAt: "2027-01-04T01:00:00.000Z" });
  expect(JSON.stringify(await attempt(a, first.attemptId))).not.toContain(first.state);
  // An open popup is not a connection in progress.
  expect((await state(a)).status).toBe("disconnected");

  const connect = await signup(web, "new");
  // Starting again ends the unused attempt.
  const old = { ...first, mode: "coexistence", ...fakeSignup(first.attemptId) };
  const { attemptId, state: secret, mode, code: grant, wabaId, phoneNumberId } = old;
  const stale = { attemptId, state: secret, mode, code: grant, wabaId, phoneNumberId };
  expect(code(await web("connect", stale))).toBe("WHATSAPP_SIGNUP_EXPIRED");
  expect(code(await web("signup", input))).toBe("WHATSAPP_SIGNUP_EXPIRED");

  const good = { ...connect, pin: "012345" };
  expect((await web("connect", good, "https://evil.example")).statusCode).toBe(403);
  expect((await a.call("POST", "whatsapp/connect", good)).statusCode).toBe(403);
  expect(code(await (await browser(a))("connect", good))).toBe("WHATSAPP_SIGNUP_EXPIRED");
  expect((await (await browser(b))("connect", good)).statusCode).toBe(404);
  expect(code(await web("connect", { ...good, state: randomUUID() }))).toBe(
    "WHATSAPP_SIGNUP_EXPIRED",
  );
  // A simulation accepts only its own synthetic identifiers.
  for (const changed of [
    { wabaId: "102290129340398", phoneNumberId: "106540352242922" },
    { phoneNumberId: `phone-${randomUUID()}` },
    { code: "stolen" },
  ])
    expect(code(await web("connect", { ...good, ...changed }))).toBe("INVALID_INPUT");
  expect(publish).not.toHaveBeenCalled();

  const [accepted, repeated] = await Promise.all([web("connect", good), web("connect", good)]);
  expect([accepted.statusCode, repeated.statusCode].sort()).toEqual([200, 202]);
  expect(repeated.json()).toEqual({ id: connect.attemptId });
  expect(publish.mock.calls).toEqual([[{ schoolId: a.schoolId, attemptId: connect.attemptId }]]);
  expect(code(await web("connect", { ...good, pin: "999999" }))).toBe("REQUEST_CONFLICT");

  const row = await attempt(a, connect.attemptId);
  expect(row.stage).toBe("submitted");
  expect(JSON.stringify(row)).not.toMatch(new RegExp(`${connect.code}|012345`));
  expect(
    JSON.parse(openWhatsapp(row.inputEnc ?? "", a.schoolId, "signup", connect.attemptId)),
  ).toEqual({ mode: "new", pin: "012345", ...fakeSignup(connect.attemptId, "new") });
  expect(await state(a)).toMatchObject({ status: "connecting", templates: [], driver: "fake" });
  const audit = await withSchool(a.schoolId, (tx) => tx.auditLog.findMany());
  expect(audit).toMatchObject([
    { entity: "whatsapp_attempt", action: "connect", after: { mode: "new" } },
  ]);

  // Only the newest completed sign-up keeps running.
  const next = await signup(web);
  expect((await web("connect", next)).statusCode).toBe(202);
  expect(await attempt(a, connect.attemptId)).toMatchObject({
    stage: "superseded",
    inputEnc: null,
  });
});

it("ends a sign-up after 30 minutes", async () => {
  const web = await browser(b);
  const connect = await signup(web);
  setTestNow("2027-01-04T06:30:00+05:30");
  expect(code(await web("connect", connect))).toBe("WHATSAPP_SIGNUP_EXPIRED");
  expect((await attempt(b, connect.attemptId)).stage).toBe("pending");
  expect(publish).not.toHaveBeenCalled();
});

const c = fixture({ publish });
it("shows the connection, its checklist and why it needs attention", async () => {
  const { schoolId } = c;
  expect(await state(c)).toEqual({
    schoolName: schoolId,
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
  });
  await withSchool(schoolId, (tx) =>
    makeSignup(tx, schoolId, now(), {
      stage: "failed",
      errorCode: "code_expired",
      completedAt: null,
    }),
  );
  expect(await state(c)).toMatchObject({ status: "disconnected", reason: "code_expired" });

  const later = new Date(+now() + 1000);
  const account = await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, later));
  const update = (data: object) =>
    withSchool(schoolId, (tx) => tx.whatsappAccount.update({ where: { id: account.id }, data }));
  const connected = await state(c);
  expect(connected).toMatchObject({
    status: "connected",
    reason: null,
    displayName: "Demo Driving School",
    billing: "confirmed",
    test: "passed",
  });
  expect(connected.templates).toHaveLength(5);
  expect(JSON.stringify(connected)).not.toMatch(/waba-|phone-|v1\.synthetic/);

  // A replacement that is running or has failed leaves the working connection in use.
  const replacement = await withSchool(schoolId, (tx) =>
    makeSignup(tx, schoolId, new Date(+later + 1000), {
      stage: "submitted",
      inputEnc: "v1.secret",
      completedAt: null,
    }),
  );
  expect(await state(c)).toMatchObject({ status: "connected", reason: "setup_in_progress" });
  await withSchool(schoolId, (tx) =>
    tx.whatsappAttempt.update({
      where: { id: replacement.id },
      data: { stage: "failed", errorCode: "number_in_use", inputEnc: null },
    }),
  );
  expect(await state(c)).toMatchObject({ status: "connected", reason: "number_in_use" });
  // The connection still works, so a failed try is old news after a day.
  setTestNow("2027-01-05T06:00:02+05:30");
  expect(await state(c, await signIn(c))).toMatchObject({ status: "connected", reason: null });
  setTestNow(start);
  // Nor does a sign-up explain an account that it set up itself and that works by now.
  await withSchool(schoolId, (tx) =>
    tx.whatsappAttempt.updateMany({
      where: { id: account.generationId ?? "" },
      data: {
        stage: "failed",
        errorCode: "templates_failed",
        completedAt: null,
        createdAt: new Date(+later + 2000),
      },
    }),
  );
  expect(await state(c)).toMatchObject({ status: "connected", reason: null });
  await update({ status: "action_needed", statusReason: "token_revoked" });
  expect(await state(c)).toMatchObject({ status: "action_needed", reason: "token_revoked" });

  // An account created by another driver is not a connection for this server.
  await update({ driver: "meta", wabaId: "1022901", phoneNumberId: String(randomInt(1e12, 1e14)) });
  expect(await state(c)).toMatchObject({ status: "disconnected", displayPhone: null });
});

const d = fixture({ publish });
it("gives a short-lived phrase only while a number is connected", async () => {
  const { schoolId, call } = d;
  const ask = (input: object = request()) => call("POST", "whatsapp/test", input);
  expect(code(await ask())).toBe("REQUEST_CONFLICT");
  const account = await withSchool(schoolId, (tx) =>
    makeWhatsapp(tx, schoolId, now(), {
      status: "connecting",
      statusReason: "test_pending",
      testPassedAt: null,
      connectedAt: null,
    }),
  );
  const input = request();
  const [one, two] = await Promise.all([ask(input), ask(input)]);
  expect([one.statusCode, two.statusCode].sort()).toEqual([200, 201]);
  expect(two.json()).toEqual(one.json());
  const first = challengeSchema.parse(one.json());
  expect(first.phrase).toMatch(/^TEST [2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(first.expiresAt).toBe("2027-01-04T00:40:00.000Z");
  const row = await attempt(d, first.id);
  expect(row).toMatchObject({ kind: "test", stage: "pending", generationId: account.generationId });
  expect(JSON.stringify(row)).not.toContain(first.phrase.slice(5));
  expect(await state(d)).toMatchObject({ status: "connecting", test: "pending" });

  const second = challengeSchema.parse((await ask()).json());
  expect(second.phrase).not.toBe(first.phrase);
  expect(await attempt(d, first.id)).toMatchObject({ stage: "superseded", inputEnc: null });
  expect(code(await ask(input))).toBe("WHATSAPP_SIGNUP_EXPIRED");
  setTestNow("2027-01-04T06:10:00+05:30");
  expect(await state(d)).toMatchObject({ test: "failed", testReason: "test_expired" });
  // An ID used for one kind of request cannot be used for the other.
  const web = await browser(d);
  const { clientRequestId } = await attempt(d, second.id);
  expect(code(await web("signup", { clientRequestId }))).toBe("REQUEST_CONFLICT");

  let limited = 0;
  for (let i = 0; i < 12; i++) if ((await ask()).statusCode === 429) limited++;
  expect(limited).toBeGreaterThan(0);
});
