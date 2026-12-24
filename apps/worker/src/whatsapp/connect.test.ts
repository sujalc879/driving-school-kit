import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Tx, withSchool } from "@ds/db";
import { makeSignup, resetTestDb } from "@ds/db/test";
import {
  FakeWhatsapp,
  MetaWhatsapp,
  openWhatsapp,
  sealWhatsapp,
  WhatsappError,
  whatsappDigest,
} from "@ds/integrations/whatsapp";
import { type Connect, fakeSignup } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectSchool } from "./connect.js";
import { connectedSchool, plainSchool } from "./fixtures.js";

const start = "2027-01-04T03:00:00.000Z";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const pin = "012345";
/** Save a completed popup the way the API does. */
async function submit(
  schoolId: string,
  mode: Connect["mode"] = "coexistence",
  details: { wabaId?: string; phoneNumberId?: string; code?: string } = {},
) {
  const id = randomUUID();
  const input = { mode, ...fakeSignup(id, mode), ...details, ...(mode === "new" ? { pin } : {}) };
  await withSchool(schoolId, (tx) =>
    makeSignup(tx, schoolId, now(), {
      id,
      stage: "submitted",
      completedAt: null,
      inputEnc: sealWhatsapp(JSON.stringify(input), schoolId, "signup", id),
    }),
  );
  return { job: { schoolId, attemptId: id }, input };
}
const read = (schoolId: string) =>
  withSchool(schoolId, async (tx) => ({
    account: await tx.whatsappAccount.findFirst(),
    templates: await tx.whatsappTemplate.findMany(),
    alerts: await tx.pushEvent.findMany({ include: { source: true } }),
    audit: await tx.auditLog.findMany(),
  }));
const attempt = ({ schoolId, attemptId: id }: { schoolId: string; attemptId: string }) =>
  withSchool(schoolId, (tx) => tx.whatsappAttempt.findUniqueOrThrow({ where: { id } }));

it.each([
  ["coexistence", ["exchange", "verify", "subscribe", "ensureTemplates"]],
  ["new", ["exchange", "verify", "subscribe", "register", "ensureTemplates"]],
] as const)("connects a %s number and keeps no secret but the token", async (mode, calls) => {
  const { schoolId } = await plainSchool();
  const { job, input } = await submit(schoolId, mode);
  const driver = new FakeWhatsapp();
  const register = vi.spyOn(driver, "register");
  const next = await connectSchool(job, driver, false);
  expect(driver.calls).toEqual(calls);
  if (mode === "new") expect(register).toHaveBeenCalledWith(expect.anything(), pin);

  const { account, templates, alerts, audit } = await read(schoolId);
  expect(next).toEqual([{ schoolId, accountId: account?.id }]);
  expect(account).toMatchObject({
    generationId: job.attemptId,
    driver: "fake",
    status: "connecting",
    isCoexistence: mode === "coexistence",
    wabaId: input.wabaId,
    phoneNumberId: input.phoneNumberId,
    displayPhone: "+919999900000",
    billingStatus: "unknown",
    testPassedAt: null,
    connectedAt: null,
    healthDueAt: now(),
  });
  const token = openWhatsapp(account?.businessTokenEnc ?? "", schoolId, "token", job.attemptId);
  expect(token).toMatch(new RegExp(`^${mode}-`));
  expect(templates).toHaveLength(5);
  expect(alerts).toEqual([]);
  expect(await attempt(job)).toMatchObject({
    stage: "completed",
    completedAt: now(),
    inputEnc: null,
    claimId: null,
  });
  expect(audit).toMatchObject([
    { entity: "whatsapp_account", action: "create", actorId: null, after: { newNumber: true } },
  ]);
  expect(JSON.stringify([audit, account, templates])).not.toMatch(
    new RegExp(`${token}|${input.code}|${pin}`),
  );
  // Repeating a finished job does nothing.
  expect(await connectSchool(job, driver, false)).toEqual([]);
  expect(driver.calls).toEqual(calls);
});

it("resumes after an interruption at each stage without repeating finished work", async () => {
  const { schoolId } = await plainSchool();
  const { job } = await submit(schoolId, "new");
  const driver = new FakeWhatsapp();
  const reached: string[] = [];
  for (const method of [
    "exchange",
    "verify",
    "subscribe",
    "register",
    "ensureTemplates",
  ] as const) {
    vi.spyOn(driver, method).mockRejectedValueOnce(new WhatsappError("provider_unavailable", true));
    await expect(connectSchool(job, driver, false)).rejects.toThrow("WhatsApp sign-up failed");
    const row = await attempt(job);
    expect(row).toMatchObject({ claimId: null, claimedAt: null });
    expect(row.inputEnc).toMatch(/^v1\./);
    reached.push(row.stage);
  }
  expect(reached).toEqual(["submitted", "exchanged", "bound", "subscribed", "registered"]);
  expect(await connectSchool(job, driver, true)).toHaveLength(1);
  // Each step reached Meta once. The rejected calls never got as far as the fake.
  expect(driver.calls).toEqual(["exchange", "verify", "subscribe", "register", "ensureTemplates"]);
  expect((await attempt(job)).stage).toBe("completed");
});

it("holds a sign-up for one worker and takes over only an abandoned claim", async () => {
  const { schoolId } = await plainSchool();
  const { job } = await submit(schoolId);
  const driver = new FakeWhatsapp();
  const other = new FakeWhatsapp();
  vi.spyOn(driver, "exchange").mockImplementationOnce(async () => {
    expect(await connectSchool(job, other, false)).toEqual([]);
    expect(other.calls).toEqual([]);
    setTestNow("2027-01-04T03:02:00.001Z");
    // The first worker looks dead now. The second one finishes the sign-up.
    expect(await connectSchool(job, other, false)).toHaveLength(1);
    return "late-token";
  });
  expect(await connectSchool(job, driver, false)).toEqual([]);
  expect(driver.calls).toEqual([]);
  const { account } = await read(schoolId);
  const token = openWhatsapp(account?.businessTokenEnc ?? "", schoolId, "token", job.attemptId);
  expect(token).not.toBe("late-token");
});

it("refuses an unverified or conflicting number and leaves a working connection alone", async () => {
  const school = await connectedSchool();
  const { schoolId } = school;
  const taken = await connectedSchool();
  const working = await read(schoolId);
  const rejected = (code: string) => (driver: FakeWhatsapp) => {
    vi.spyOn(driver, "verify").mockRejectedValueOnce(new WhatsappError(code));
  };
  for (const [reason, prepare, details] of [
    [
      "code_expired",
      (d: FakeWhatsapp) =>
        vi.spyOn(d, "exchange").mockRejectedValueOnce(new WhatsappError("meta_100")),
      {},
    ],
    ["invalid_grant", rejected("invalid_grant"), {}],
    ["phone_mismatch", rejected("phone_mismatch"), {}],
    ["verification_failed", rejected("meta_10"), {}],
    [
      "mode_mismatch",
      (d: FakeWhatsapp) => {
        d.identity = { displayName: "School", displayPhone: "+919999900001", coexistence: false };
      },
      {},
    ],
    [
      "number_in_use",
      () => {},
      { wabaId: taken.account.wabaId ?? "", phoneNumberId: taken.account.phoneNumberId ?? "" },
    ],
  ] as const) {
    const { job } = await submit(schoolId, "coexistence", details);
    const driver = new FakeWhatsapp();
    prepare(driver);
    expect(await connectSchool(job, driver, false)).toEqual([]);
    expect(await attempt(job), reason).toMatchObject({
      stage: "failed",
      errorCode: reason,
      inputEnc: null,
      claimId: null,
    });
    expect(driver.calls).not.toContain("subscribe");
    const after = await read(schoolId);
    expect(after.account).toEqual(working.account);
    expect(after.alerts).toEqual([]);
  }
  expect((await read(taken.schoolId)).account).toEqual(taken.account);
});

it("replaces a number only after verification and keeps proof for the same one", async () => {
  const school = await connectedSchool();
  const { schoolId, account: old } = school;
  const test = (stage: string) => (tx: Tx) =>
    makeSignup(tx, schoolId, now(), {
      kind: "test",
      stage,
      generationId: old.generationId,
      stateHash: whatsappDigest(randomUUID(), schoolId, "challenge"),
      completedAt: null,
      inputEnc: stage === "sent" ? null : "v1.secret",
    });
  const waiting = await school.within(test("matched"));

  // Reconnecting the same number renews the token. Nothing else has to be proven again.
  const same = await submit(schoolId, "coexistence", {
    wabaId: old.wabaId ?? "",
    phoneNumberId: old.phoneNumberId ?? "",
  });
  await connectSchool(same.job, new FakeWhatsapp(), false);
  const renewed = (await read(schoolId)).account;
  expect(renewed).toMatchObject({
    id: old.id,
    generationId: old.generationId,
    status: "connected",
    testPassedAt: old.testPassedAt,
  });
  expect(renewed?.businessTokenEnc).not.toBe(old.businessTokenEnc);
  expect((await attempt({ schoolId, attemptId: waiting.id })).stage).toBe("matched");

  const other = await submit(schoolId, "new");
  await connectSchool(other.job, new FakeWhatsapp(), false);
  const { account, templates, audit } = await read(schoolId);
  expect(account).toMatchObject({
    id: old.id,
    generationId: other.job.attemptId,
    status: "connecting",
    testPassedAt: null,
    connectedAt: null,
    billingStatus: "unknown",
    qualityRating: null,
  });
  expect(templates).toHaveLength(5);
  expect((await attempt({ schoolId, attemptId: waiting.id })).stage).toBe("superseded");
  expect(audit.map((row) => row.after)).toEqual(
    expect.arrayContaining([
      { status: "connected", newNumber: false, coexistence: true },
      { status: "connecting", newNumber: true, coexistence: false },
    ]),
  );
});

it("stops quietly when a newer sign-up takes over", async () => {
  const { schoolId } = await plainSchool();
  const { job } = await submit(schoolId);
  const driver = new FakeWhatsapp();
  vi.spyOn(driver, "subscribe").mockImplementationOnce(async () => {
    await withSchool(schoolId, (tx) =>
      tx.whatsappAttempt.update({
        where: { id: job.attemptId },
        data: { stage: "superseded", inputEnc: null, claimId: null, claimedAt: null },
      }),
    );
  });
  expect(await connectSchool(job, driver, false)).toEqual([]);
  expect((await attempt(job)).stage).toBe("superseded");
  const { account, alerts, templates } = await read(schoolId);
  expect(account?.status).toBe("connecting");
  expect([alerts, templates]).toEqual([[], []]);
});

it("asks the owner to act when setup fails after the number was bound", async () => {
  const { schoolId, ownerId } = await plainSchool();
  const { job } = await submit(schoolId, "new");
  const driver = new FakeWhatsapp();
  vi.spyOn(driver, "register").mockRejectedValueOnce(new WhatsappError("meta_133005"));
  expect(await connectSchool(job, driver, false)).toEqual([]);
  expect(await attempt(job)).toMatchObject({ stage: "failed", errorCode: "registration_failed" });
  const first = await read(schoolId);
  expect(first.account).toMatchObject({
    status: "action_needed",
    statusReason: "registration_failed",
  });
  expect(first.alerts).toMatchObject([
    {
      recipientId: ownerId,
      kind: "whatsapp_action_needed",
      source: { entity: "whatsapp_account", after: { reason: "registration_failed" } },
    },
  ]);

  // Three attempts without an answer also end the sign-up instead of leaving it hanging.
  const later = await submit(schoolId);
  const down = new FakeWhatsapp();
  vi.spyOn(down, "subscribe").mockRejectedValue(new WhatsappError("provider_unavailable", true));
  for (const final of [false, false, true])
    await expect(connectSchool(later.job, down, final)).rejects.toThrow("WhatsApp sign-up failed");
  expect(await attempt(later.job)).toMatchObject({
    stage: "failed",
    errorCode: "provider_unavailable",
  });

  // Details that were changed or encrypted with another key are never used.
  const tampered = await submit(schoolId);
  await withSchool(schoolId, (tx) =>
    tx.whatsappAttempt.update({
      where: { id: tampered.job.attemptId },
      data: { inputEnc: sealWhatsapp("{}", schoolId, "signup", randomUUID()) },
    }),
  );
  const unused = new FakeWhatsapp();
  await expect(connectSchool(tampered.job, unused, true)).rejects.toThrow();
  expect(unused.calls).toEqual([]);
  expect(await attempt(tampered.job)).toMatchObject({
    stage: "failed",
    errorCode: "setup_interrupted",
  });
});

it("drives Meta's API in order without exposing the code, PIN or app secret", async () => {
  const { schoolId } = await plainSchool();
  const appSecret = randomUUID();
  const token = `token-${randomUUID()}`;
  const ids = { wabaId: "102290129340398", phoneNumberId: "106540352242922" };
  const { job } = await submit(schoolId, "new", { ...ids, code: "one-time-code" });
  const requests: { method: string; path: string; url: string; body: string }[] = [];
  const created: { name: string; components: { type: string; format?: string }[] }[] = [];
  const driver = new MetaWhatsapp(
    { appId: "55", appSecret, graphVersion: "v25.0" },
    async (input, init) => {
      const req = new Request(input, init);
      const path = new URL(req.url).pathname.replace("/v25.0/", "");
      const body = await req.clone().text();
      requests.push({ method: req.method, path, url: req.url, body });
      if (path === "oauth/access_token") return Response.json({ access_token: token });
      if (path === "debug_token")
        return Response.json({
          data: {
            app_id: "55",
            is_valid: true,
            granular_scopes: [
              { scope: "whatsapp_business_management", target_ids: [ids.wabaId] },
              { scope: "whatsapp_business_messaging", target_ids: [ids.wabaId] },
            ],
          },
        });
      if (path.endsWith("/phone_numbers"))
        return Response.json({
          data: [
            {
              id: ids.phoneNumberId,
              display_phone_number: "+91 99999 00009",
              verified_name: "Demo Driving School",
              is_on_biz_app: false,
            },
          ],
        });
      if (path === "55/uploads") return Response.json({ id: "upload:sample" });
      if (path === "upload:sample") return Response.json({ h: "handle" });
      if (path.endsWith("/message_templates")) {
        if (req.method === "GET") return Response.json({ data: [] });
        const template = JSON.parse(body);
        created.push(template);
        return Response.json({
          id: String(created.length),
          status: "PENDING",
          category: template.category,
        });
      }
      return Response.json({ success: true });
    },
  );
  expect(await connectSchool(job, driver, false)).toHaveLength(1);
  const steps = requests.map((r) => `${r.method} ${r.path}`);
  expect(steps.slice(0, 6)).toEqual([
    "POST oauth/access_token",
    "GET debug_token",
    `GET ${ids.wabaId}/phone_numbers`,
    `POST ${ids.wabaId}/subscribed_apps`,
    `POST ${ids.phoneNumberId}/register`,
    `GET ${ids.wabaId}/message_templates`,
  ]);
  expect(created).toHaveLength(5);
  expect(created.filter((t) => t.components[0]?.format === "DOCUMENT").map((t) => t.name)).toEqual([
    "admission_receipt",
    "payment_receipt",
  ]);
  const { account, templates } = await read(schoolId);
  expect(account).toMatchObject({ driver: "meta", ...ids, displayPhone: "+919999900009" });
  expect(templates.map((t) => t.status)).toEqual(Array(5).fill("pending"));
  // Only the token check puts a credential in an address, and only server to server.
  for (const { url, path } of requests) {
    expect(url).not.toMatch(new RegExp(`${appSecret}|one-time-code|${pin}`));
    if (path !== "debug_token") expect(url).not.toContain(token);
  }
});
