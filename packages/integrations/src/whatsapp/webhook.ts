import { isOptOut } from "@ds/shared";
import { normalizeIndianPhone } from "@ds/shared/phone";
import { z } from "zod";

// Provider identifiers are visible ASCII, which keeps them safe to store and compare.
const id = z.string().regex(/^[\x21-\x7e]{1,512}$/);
const person = {
  id,
  wabaId: id,
  at: z.iso.datetime(),
  phone: z.string().nullable(),
  userId: id.nullable(),
};
const inbound = z.strictObject({ ...person, type: z.string(), text: z.string().nullable() });
const deliveryStatus = z.enum(["sent", "delivered", "read", "failed"]);

/** One event in our own terms. Names, media, prices and unknown fields are never kept. */
export const callbackEventSchema = z.discriminatedUnion("kind", [
  inbound.extend({ kind: z.literal("message") }),
  inbound.extend({ kind: z.literal("opt_out") }),
  z.strictObject({ ...person, kind: z.literal("identity"), previousUserId: id }),
  z.strictObject({
    ...person,
    kind: z.literal("status"),
    status: deliveryStatus,
    correlationId: z.uuid().nullable(),
    error: z.string().nullable(),
  }),
]);
export type CallbackEvent = z.infer<typeof callbackEventSchema>;
export type CallbackBatch = { wabaId: string; phoneNumberId: string; events: CallbackEvent[] };

// RESEARCH_NOTES §1.8. A username can hide the phone number and an event can omit the
// user ID, so treat both as optional everywhere.
const seconds = z.string().regex(/^\d{1,12}$/);
const contactSchema = z.object({ wa_id: id.optional(), user_id: id.optional() });
const messageSchema = z.object({
  id,
  timestamp: seconds,
  type: z.string().min(1).max(64),
  from: id.optional(),
  from_user_id: id.optional(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ text: z.string() }).optional(),
  system: z
    .object({ wa_id: id.optional(), user_id: id.optional(), previous_user_id: id.optional() })
    .optional(),
});
const statusSchema = z.object({
  id,
  timestamp: seconds,
  status: z.string().min(1).max(64),
  recipient_id: id.optional(),
  recipient_user_id: id.optional(),
  biz_opaque_callback_data: z.string().optional(),
  errors: z.array(z.object({ code: z.int() })).optional(),
});
const valueSchema = z.object({
  metadata: z.object({ phone_number_id: id, display_phone_number: z.string().optional() }),
  contacts: z.array(contactSchema).default([]),
  messages: z.array(messageSchema).default([]),
  statuses: z.array(statusSchema).default([]),
});
const envelopeSchema = z.object({
  object: z.string(),
  entry: z.array(
    z.object({ id, changes: z.array(z.object({ field: z.string(), value: z.unknown() })) }),
  ),
});

type Contact = z.infer<typeof contactSchema>;
const digits = (value?: string) => value?.replace(/\D/g, "") || undefined;
const instant = (value: string) => new Date(Number(value) * 1000).toISOString();

function phoneNumber(value?: string) {
  const number = digits(value);
  if (!number || !/^\d{6,15}$/.test(number)) return null;
  try {
    return normalizeIndianPhone(`+${number}`);
  } catch {
    return `+${number}`;
  }
}

// Join a contact only when it clearly describes this person.
function userIdFor(contacts: Contact[], phone?: string) {
  const known = contacts.find((c) => c.wa_id !== undefined && c.wa_id === phone);
  const [only, ...others] = contacts;
  const match = known ?? (!others.length && (!only?.wa_id || !phone) ? only : undefined);
  return match?.user_id;
}

function messageEvent(
  wabaId: string,
  contacts: Contact[],
  m: z.infer<typeof messageSchema>,
): CallbackEvent {
  const { from, system } = m;
  const base = { id: m.id, wabaId, at: instant(m.timestamp) };
  // Meta reports an ID change alone or together with a new number. Both name the old ID.
  const previousUserId = system?.previous_user_id ?? m.from_user_id;
  if (system?.user_id && previousUserId && previousUserId !== system.user_id)
    return {
      ...base,
      kind: "identity",
      phone: phoneNumber(system.wa_id),
      userId: system.user_id,
      previousUserId,
    };
  const text = (m.text?.body ?? m.button?.text)?.slice(0, 4096) ?? null;
  return {
    ...base,
    kind: text !== null && isOptOut(text) ? "opt_out" : "message",
    phone: phoneNumber(from),
    userId: m.from_user_id ?? userIdFor(contacts, from) ?? null,
    type: m.type,
    text,
  };
}

function statusEvent(
  wabaId: string,
  contacts: Contact[],
  s: z.infer<typeof statusSchema>,
): CallbackEvent | undefined {
  const status = deliveryStatus.safeParse(s.status);
  if (!status.success) return;
  const correlation = z.uuid().safeParse(s.biz_opaque_callback_data);
  return {
    id: s.id,
    wabaId,
    at: instant(s.timestamp),
    kind: "status",
    status: status.data,
    phone: phoneNumber(s.recipient_id),
    userId: s.recipient_user_id ?? userIdFor(contacts, s.recipient_id) ?? null,
    correlationId: correlation.success ? correlation.data.toLowerCase() : null,
    error: status.data === "failed" ? `meta_${s.errors?.[0]?.code ?? "unknown"}` : null,
  };
}

/**
 * Split a verified webhook body by business account and number. It throws on a malformed
 * message envelope and skips event types that M7 doesn't use, including the messages an
 * owner sends from the WhatsApp Business app.
 */
export function webhookBatches(input: unknown): CallbackBatch[] {
  const envelope = envelopeSchema.parse(input);
  if (envelope.object !== "whatsapp_business_account") return [];
  const batches: CallbackBatch[] = [];
  for (const { id: wabaId, changes } of envelope.entry)
    for (const change of changes) {
      if (change.field !== "messages") continue;
      const { metadata, contacts, messages, statuses } = valueSchema.parse(change.value);
      const own = digits(metadata.display_phone_number);
      const events = [
        ...messages
          .filter((m) => !own || digits(m.from) !== own)
          .map((m) => messageEvent(wabaId, contacts, m)),
        ...statuses.map((s) => statusEvent(wabaId, contacts, s)).filter((e) => e !== undefined),
      ];
      if (events.length) batches.push({ wabaId, phoneNumberId: metadata.phone_number_id, events });
    }
  return batches;
}

/** Delivered and read reports for one message are separate events. */
export function callbackKey(event: CallbackEvent) {
  if (event.kind === "status") return `status:${event.id}:${event.status}`;
  return `${event.kind === "identity" ? "identity" : "message"}:${event.id}`;
}
