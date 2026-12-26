import { createHmac, randomInt, randomUUID } from "node:crypto";
import * as db from "@ds/db";
import { makeWhatsapp } from "@ds/db/test";
import { fakeWebhook, openWhatsapp } from "@ds/integrations/whatsapp";
import { now } from "@ds/shared/time";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { fixture } from "../modules/owner/fixtures.js";
import type { Publish } from "../plugins/after-commit.js";

// Real queries throughout. One test makes a single lookup fail, as a lost connection would.
vi.mock("@ds/db", async (original) => {
  const actual = await original<typeof db>();
  return { ...actual, findSchoolForWhatsapp: vi.fn(actual.findSchoolForWhatsapp) };
});
const { withSchool } = db;
const secret = "synthetic-app-secret";
const token = "synthetic-verify-token";
vi.stubEnv("META_APP_SECRET", secret);
vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", token);
const publish = vi.fn<Publish>(async () => {});
const a = fixture({ publish });
const b = fixture({ publish });
const url = "/v1/webhooks/whatsapp";
const phone = "+919999900123";

type Account = Awaited<ReturnType<typeof makeWhatsapp>>;
let first: Account;
let second: Account;
beforeAll(async () => {
  first = await withSchool(a.schoolId, (tx) => makeWhatsapp(tx, a.schoolId, now()));
  second = await withSchool(b.schoolId, (tx) => makeWhatsapp(tx, b.schoolId, now()));
});
afterEach(() => publish.mockReset().mockResolvedValue());

const sign = (body: string | Buffer, key = secret) =>
  `sha256=${createHmac("sha256", key).update(body).digest("hex")}`;
function post(body: string | Buffer, signature: string | string[] | undefined = sign(body)) {
  return a.app.inject({
    method: "POST",
    url,
    headers: {
      "content-type": "application/json",
      ...(signature === undefined ? {} : { "x-hub-signature-256": signature }),
    },
    payload: body,
  });
}
const callbacks = (schoolId: string) =>
  withSchool(schoolId, (tx) => tx.whatsappCallback.findMany({ orderBy: { createdAt: "asc" } }));
const counts = () =>
  Promise.all(
    [a, b].map(({ schoolId }) =>
      withSchool(schoolId, async (tx) => [
        await tx.whatsappCallback.count(),
        await tx.message.count(),
        await tx.auditLog.count(),
      ]),
    ),
  );
const hello = (text = "Hello", id = randomUUID()) =>
  fakeWebhook.message(now(), { phone }, text, id);

it("rejects a bad signature before parsing or storage", async () => {
  const before = await counts();
  const body = fakeWebhook.body(fakeWebhook.envelope(first, { messages: [hello()] }));
  const spaced = JSON.stringify(JSON.parse(body), null, 1);
  for (const [sent, signature] of [
    [body, sign(body, randomUUID())],
    [body, ""],
    [body, sign(body).slice(7)],
    [body, `${sign(body)}00`],
    [body, `${sign(body)}, ${sign(body)}`],
    [body, sign(body).toUpperCase()],
    // The same JSON with different whitespace is not what Meta signed.
    [spaced, sign(body)],
    ["not json", sign("other")],
    ["", sign("other")],
  ] as const) {
    const response = await post(sent, signature);
    expect(response.statusCode, signature).toBe(401);
    expect(response.json().error.code).toBe("WHATSAPP_SIGNATURE_INVALID");
  }
  const unsigned = await a.app.inject({ method: "POST", url, payload: JSON.parse(body) });
  expect(unsigned.statusCode).toBe(401);
  expect(await counts()).toEqual(before);
  expect(publish).not.toHaveBeenCalled();
});

it("echoes a challenge only for the configured token", async () => {
  const get = (query: Record<string, string>) =>
    a.app.inject({ method: "GET", url: `${url}?${new URLSearchParams(query)}` });
  const good = { "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "<b>11</b>" };
  const response = await get(good);
  expect(response.statusCode).toBe(200);
  expect(response.body).toBe("<b>11</b>");
  expect(response.headers).toMatchObject({
    "content-type": "text/plain; charset=utf-8",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  for (const changed of [
    { "hub.verify_token": "wrong" },
    { "hub.verify_token": "" },
    { "hub.mode": "unsubscribe" },
    { "hub.challenge": "" },
  ]) {
    const refused = await get({ ...good, ...changed });
    expect(refused.statusCode).toBe(403);
    expect(refused.body).not.toContain("11");
  }
  expect((await get({})).statusCode).toBe(403);
});

it("verifies the original bytes and durably accepts mixed batches", async () => {
  const before = (await callbacks(a.schoolId)).length;
  const id = randomUUID();
  const report = fakeWebhook.status(now(), { id: "wamid.out.1", status: "sent" });
  const parts = [
    fakeWebhook.envelope(first, { messages: [hello("Hello", id), hello("stop")] }),
    fakeWebhook.envelope({ wabaId: "waba-x", phoneNumberId: "phone-x" }, { messages: [hello()] }),
    fakeWebhook.envelope(second, { statuses: [report, { ...report, status: "delivered" }] }),
    // The right number under a different business is not this school's account.
    fakeWebhook.envelope({ ...first, wabaId: second.wabaId }, { messages: [hello()] }),
  ];
  // Indented and non-ASCII bytes verify as received.
  const body = Buffer.from(
    JSON.stringify(JSON.parse(fakeWebhook.body(...parts)), null, 2).replace("Hello", "नमस्ते"),
  );
  const response = await post(body);
  expect([response.statusCode, response.body]).toEqual([200, ""]);

  const mine = (await callbacks(a.schoolId)).slice(before);
  const theirs = await callbacks(b.schoolId);
  expect(mine.map((row) => row.kind).sort()).toEqual(["message", "opt_out"]);
  expect(theirs.map((row) => row.eventKey).sort()).toEqual([
    "status:wamid.out.1:delivered",
    "status:wamid.out.1:sent",
  ]);
  for (const row of mine)
    expect(row).toMatchObject({ status: "pending", generationId: first.generationId });
  const greeting = mine.find((row) => row.kind === "message");
  if (!greeting?.payloadEnc) throw Error();
  const open = (schoolId: string) =>
    JSON.parse(openWhatsapp(greeting.payloadEnc ?? "", schoolId, "callback", greeting.id));
  expect(open(a.schoolId)).toMatchObject({ phone, text: "नमस्ते", wabaId: first.wabaId });
  expect(() => open(b.schoolId)).toThrow(/authenticate/);
  expect(JSON.stringify(mine)).not.toContain(phone.slice(1));
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(4));
  expect(publish.mock.calls.map(([job]) => job)).toEqual(
    expect.arrayContaining(
      [...mine, ...theirs].map((row) => ({ schoolId: row.schoolId, callbackId: row.id })),
    ),
  );
  // The request only stores events. A job applies them.
  expect(await counts()).toEqual([
    [before + 2, 0, 0],
    [2, 0, 0],
  ]);

  // Meta repeats a delivery. Nothing is stored or queued again.
  publish.mockClear();
  expect((await post(body)).statusCode).toBe(200);
  expect(await callbacks(a.schoolId)).toHaveLength(before + 2);
  expect(await callbacks(b.schoolId)).toEqual(theirs);
  expect(publish).not.toHaveBeenCalled();
});

it("asks Meta to retry after a storage failure and completes the rest of the batch", async () => {
  const [mine, theirs] = [randomUUID(), randomUUID()];
  const body = fakeWebhook.body(
    fakeWebhook.envelope(first, { messages: [hello("One", mine)] }),
    fakeWebhook.envelope(second, { messages: [hello("Two", theirs)] }),
  );
  const stored = async (schoolId: string, id: string) =>
    (await callbacks(schoolId)).filter((row) => row.eventKey === `message:wamid.in.${id}`).length;
  vi.mocked(db.findSchoolForWhatsapp)
    .mockResolvedValueOnce(a.schoolId)
    .mockRejectedValueOnce(new Error("connection lost with private details"));
  const failed = await post(body);
  expect(failed.statusCode).toBe(503);
  expect(failed.json().error).toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  expect(failed.body).not.toContain("private");
  expect([await stored(a.schoolId, mine), await stored(b.schoolId, theirs)]).toEqual([1, 0]);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

  expect((await post(body)).statusCode).toBe(200);
  expect([await stored(a.schoolId, mine), await stored(b.schoolId, theirs)]).toEqual([1, 1]);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
});

it("answers without waiting for Redis and keeps events a failed queue never received", async () => {
  const warning = vi.spyOn(a.app.monitor, "warn");
  let fail = () => {};
  publish.mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error("queue unavailable"));
      }),
  );
  const id = randomUUID();
  const response = await post(
    fakeWebhook.body(fakeWebhook.envelope(first, { messages: [hello("Later", id)] })),
  );
  expect(response.statusCode).toBe(200);
  expect(publish).toHaveBeenCalledOnce();
  expect(warning).not.toHaveBeenCalled();
  fail();
  await vi.waitFor(() =>
    expect(warning).toHaveBeenCalledWith(
      "job_deferred",
      expect.objectContaining({ queue: "whatsapp", schoolId: a.schoolId }),
      Error("queue unavailable"),
    ),
  );
  warning.mockRestore();
  expect(
    (await callbacks(a.schoolId)).find((row) => row.eventKey === `message:wamid.in.${id}`),
  ).toMatchObject({ status: "pending" });
});

it("refuses malformed or oversized signed data and ignores an account from another driver", async () => {
  const before = await counts();
  for (const body of ["{", "[]", '{"object":"whatsapp_business_account"}'])
    expect((await post(body)).statusCode, body).toBe(400);
  const large = Buffer.alloc(3 * 1024 * 1024 + 1, " ");
  const refused = await post(large);
  expect(refused.statusCode).toBe(413);
  expect(refused.json().error.code).toBe("INVALID_INPUT");

  // This process simulates WhatsApp, so it must not act for a live account.
  const metaId = () => String(randomInt(1e12, 1e14));
  const live = { driver: "meta", wabaId: metaId(), phoneNumberId: metaId() };
  await withSchool(b.schoolId, (tx) =>
    tx.whatsappAccount.update({ where: { id: second.id }, data: live }),
  );
  const body = fakeWebhook.body(fakeWebhook.envelope(live, { messages: [hello()] }));
  expect((await post(body)).statusCode).toBe(200);
  expect(await counts()).toEqual(before);
  expect(publish).not.toHaveBeenCalled();
});

it("exempts only the exact callback route from the session and version checks", async () => {
  const app = a.app;
  for (const [method, path] of [
    ["HEAD", url],
    ["PUT", url],
    ["DELETE", url],
    ["POST", `${url}/other`],
    ["POST", "/v1/webhooks"],
  ] as const)
    expect((await app.inject({ method, url: path })).statusCode, `${method} ${path}`).toBe(404);
  // JSON handling and the guards of every other route are unchanged.
  const other = await app.inject({ method: "PATCH", url: "/v1/owner/settings", payload: {} });
  expect(other.statusCode).toBe(426);
  const unversioned = { "x-app-version": "0.2.0" };
  expect(
    (await app.inject({ method: "GET", url: "/v1/owner/settings", headers: unversioned }))
      .statusCode,
  ).toBe(401);
  expect((await a.call("PATCH", "settings", { name: a.schoolId })).statusCode).toBe(200);
});
