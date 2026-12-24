import { expect, it } from "vitest";
import {
  callbackEventSchema,
  callbackKey,
  fakeWebhook,
  verifyWhatsappSignature,
  webhookBatches,
  whatsappSignature,
} from "./index.js";

const at = new Date("2027-01-04T03:00:00Z");
const account = { wabaId: "waba-1", phoneNumberId: "phone-1" };
const phone = "+919999900123";
const parse = (value: Parameters<typeof fakeWebhook.envelope>[1], field?: string) =>
  webhookBatches(JSON.parse(fakeWebhook.body(fakeWebhook.envelope(account, value, field))));

it("verifies one signature over the exact bytes", () => {
  const body = Buffer.from('{"entry": []}');
  const header = whatsappSignature(body, "secret");
  expect(verifyWhatsappSignature(body, header, "secret")).toBe(true);
  for (const [bytes, value, secret] of [
    [Buffer.from('{"entry":[]}'), header, "secret"],
    [body, header, "other"],
    [body, header, ""],
    [body, header, undefined],
    [body, undefined, "secret"],
    [body, `${header}, ${header}`, "secret"],
    [body, [header, header], "secret"],
    [body, header.toUpperCase(), "secret"],
    [body, header.slice(0, -2), "secret"],
    [body, header.slice(7), "secret"],
  ] as const)
    expect(verifyWhatsappSignature(bytes, value as string, secret)).toBe(false);
});

it("reads a person by phone, by user ID or by both and never guesses between contacts", () => {
  const text = (from: { phone?: string; userId?: string }, contacts?: object[]) =>
    parse({ contacts, messages: [fakeWebhook.message(at, from, "Hello")] })[0]?.events[0];
  expect(text({ phone, userId: "IN.1" })).toMatchObject({
    kind: "message",
    phone,
    userId: "IN.1",
    text: "Hello",
    at: at.toISOString(),
    wabaId: "waba-1",
  });
  const wa_id = phone.slice(1);
  expect(text({ phone }, [{ wa_id, user_id: "IN.2", profile: { name: "Private" } }])).toMatchObject(
    { phone, userId: "IN.2" },
  );
  expect(text({ userId: "IN.3" }, [{ user_id: "IN.3" }])).toMatchObject({
    phone: null,
    userId: "IN.3",
  });
  expect(text({ phone }, [{ user_id: "IN.4" }])).toMatchObject({ phone, userId: "IN.4" });
  // A contact for a different number, or several unnamed ones, says nothing about this sender.
  expect(text({ phone }, [{ wa_id: "919999900999", user_id: "IN.5" }])?.userId).toBeNull();
  expect(text({ phone }, [{ user_id: "IN.6" }, { user_id: "IN.7" }])?.userId).toBeNull();
});

it("separates opt-outs, identity changes, delivery reports and owner echoes", () => {
  const status = { id: "wamid.1", status: "delivered", recipient_id: phone.slice(1) };
  const correlation = "3F0E8C5C-7A53-4F0E-9A53-111111111111";
  const system = (fields: object) => ({
    ...fakeWebhook.message(at, { userId: "IN.old" }, ""),
    type: "system",
    text: undefined,
    system: fields,
  });
  const [batch, ...rest] = parse({
    messages: [
      fakeWebhook.message(at, { phone }, " sToP "),
      system({ type: "user_changed_user_id", user_id: "IN.new", previous_user_id: "IN.old" }),
      system({ type: "user_changed_user_id", user_id: "IN.newer" }),
      // Sent by the owner from the WhatsApp Business app on the same number.
      fakeWebhook.message(at, { phone: "+919999900000" }, "STOP"),
    ],
    statuses: [
      fakeWebhook.status(at, { ...status, biz_opaque_callback_data: correlation }),
      fakeWebhook.status(at, {
        ...status,
        status: "failed",
        errors: [{ code: 131026, title: "Private detail" }],
      }),
      fakeWebhook.status(at, { ...status, status: "deleted" }),
    ],
  });
  expect(rest).toEqual([]);
  expect(batch?.events.map(({ kind }) => kind)).toEqual([
    "opt_out",
    "identity",
    "identity",
    "status",
    "status",
  ]);
  expect(batch?.events[1]).toMatchObject({ previousUserId: "IN.old", userId: "IN.new" });
  expect(batch?.events[2]).toMatchObject({ previousUserId: "IN.old", userId: "IN.newer" });
  expect(batch?.events[3]).toMatchObject({
    correlationId: correlation.toLowerCase(),
    error: null,
    phone,
  });
  expect(batch?.events[4]).toMatchObject({ correlationId: null, error: "meta_131026" });
  expect(new Set(batch?.events.map(callbackKey)).size).toBe(5);
  for (const event of batch?.events ?? []) expect(callbackEventSchema.parse(event)).toEqual(event);
  expect(JSON.stringify(batch)).not.toContain("Private");
});

it("skips unused event types and refuses malformed message data", () => {
  const echo = fakeWebhook.message(at, { phone }, "STOP");
  expect(parse({ messages: [echo] }, "smb_message_echoes")).toEqual([]);
  expect(webhookBatches({ object: "page", entry: [] })).toEqual([]);
  expect(webhookBatches({ object: "whatsapp_business_account", entry: [] })).toEqual([]);
  for (const bad of [null, {}, { object: "whatsapp_business_account" }])
    expect(() => webhookBatches(bad)).toThrow();
  for (const message of [
    {},
    { ...echo, id: "" },
    { ...echo, id: "a\u0000b" },
    { ...echo, timestamp: "now" },
  ])
    expect(() => parse({ messages: [message] })).toThrow();
});
