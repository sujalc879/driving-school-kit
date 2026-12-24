import { type TemplateName, templateNameSchema } from "@ds/shared/contract";
import { z } from "zod";
import { type SendInput, WhatsappError } from "./types.js";

const examples = {
  student: "Aarav Demo",
  course: "Manual car",
  slot_time: "7:00 AM",
  start_date: "07 Dec 2026",
  trainer: "Suresh Demo",
  amount: "₹2,000",
  mode: "Cash",
  balance: "₹4,000",
  paid: "₹2,000",
  fee: "₹6,000",
  receipt_no: "DEMO/2026-27/0001",
  done: "1",
  total: "25",
  lesson_title: "Controls",
  remaining: "24",
  fee_status: "Paid in full",
};

// RESEARCH_NOTES §1.9. Each Utility body fixes the order sent to Meta. Currency
// labels come from formatINR in the event producer. New wording needs a new name.
function definition(
  name: TemplateName,
  params: (keyof typeof examples)[],
  text: string,
  document = false,
) {
  return {
    name,
    language: "en",
    category: "UTILITY",
    version: 1,
    params,
    text,
    document,
    examples: params.map((k) => examples[k]),
  };
}

export const templateDefinitions = [
  definition(
    "admission_receipt",
    [
      "student",
      "amount",
      "mode",
      "course",
      "receipt_no",
      "balance",
      "slot_time",
      "start_date",
      "trainer",
    ],
    "Hi {{1}}, welcome! We received {{2}} ({{3}}) for {{4}}. Receipt {{5}}. Balance: {{6}}. Your class: daily at {{7}} from {{8}} with {{9}}.",
    true,
  ),
  definition(
    "admission_welcome",
    ["student", "course", "slot_time", "start_date", "trainer", "balance"],
    "Hi {{1}}, welcome! You are enrolled in {{2}}. Your class: daily at {{3}} from {{4}} with {{5}}. Fee due: {{6}}.",
  ),
  definition(
    "payment_receipt",
    ["student", "amount", "mode", "receipt_no", "paid", "fee", "balance"],
    "Hi {{1}}, we received {{2}} ({{3}}). Receipt {{4}}. Total paid {{5}} of {{6}}. Balance: {{7}}.",
    true,
  ),
  definition(
    "lesson_completed",
    ["student", "done", "total", "lesson_title", "remaining"],
    'Hi {{1}}, lesson {{2}} of {{3}}, "{{4}}", is complete. {{5}} lessons to go.',
  ),
  definition(
    "course_completed",
    ["student", "total", "fee_status"],
    "Congratulations {{1}}! You have completed all {{2}} lessons. Fee status: {{3}}.",
  ),
];
export type Definition = (typeof templateDefinitions)[number];

function lookup(name: TemplateName) {
  const def = templateDefinitions.find((t) => t.name === name);
  if (!def) throw new WhatsappError("template_unknown");
  return def;
}

/** The only free-form text we send: the answer to an owner's own test phrase. */
export const ownerConfirmation = "Your driving school WhatsApp connection test succeeded.";

/** Bump this together with the provider name and wording. Meta must approve them first. */
export const templateVersion = (name: TemplateName) => lookup(name).version;

const value = z.string().min(1).max(1024);
export function templateValues(name: TemplateName, params: unknown): string[] {
  const data = z.record(z.string(), z.union([value, z.int().nonnegative()])).safeParse(params);
  const def = lookup(name);
  if (!data.success || Object.keys(data.data).length !== def.params.length)
    throw new WhatsappError("invalid_template_data");
  return def.params.map((k) => {
    const item = data.data[k];
    if (item === undefined) throw new WhatsappError("invalid_template_data");
    if (k === "mode") return item === "upi" ? "UPI" : "Cash";
    return String(item).replace(/\s+/gu, " ").trim();
  });
}
const inputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("owner_confirmation"), to: value, correlationId: z.uuid() }),
  z.strictObject({
    kind: z.literal("template"),
    to: value,
    correlationId: z.uuid(),
    name: templateNameSchema,
    version: z.int(),
    values: z.array(value),
    documentUrl: z.url({ protocol: /^https$/ }).optional(),
  }),
]);

export function messageBody(input: SendInput) {
  const checked = inputSchema.safeParse(input);
  if (!checked.success) throw new WhatsappError("invalid_message");
  const data = checked.data;
  const envelope = {
    messaging_product: "whatsapp",
    to: data.to.replace(/^\+/, ""),
    biz_opaque_callback_data: data.correlationId,
  };
  if (data.kind === "owner_confirmation")
    return {
      ...envelope,
      type: "text",
      text: { body: ownerConfirmation },
    };
  const def = lookup(data.name);
  if (
    data.version !== def.version ||
    data.values.length !== def.params.length ||
    Boolean(data.documentUrl) !== def.document
  )
    throw new WhatsappError("invalid_template_data");
  const header = data.documentUrl
    ? [
        {
          type: "header",
          parameters: [
            { type: "document", document: { link: data.documentUrl, filename: "Receipt.pdf" } },
          ],
        },
      ]
    : [];
  const body = { type: "body", parameters: data.values.map((text) => ({ type: "text", text })) };
  return {
    ...envelope,
    type: "template",
    template: { name: def.name, language: { code: def.language }, components: [...header, body] },
  };
}
