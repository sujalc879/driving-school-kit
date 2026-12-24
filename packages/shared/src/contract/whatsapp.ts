import { z } from "zod";
import { ownerIdSchema, pageOf, shortText } from "./owner.ts";

export const requestIdSchema = z.strictObject({ clientRequestId: z.uuid() });
export const acceptedSchema = ownerIdSchema;
const state = z.string().min(1).max(512);
const sdkId = z.string().regex(/^\d{1,40}$/);
const code = z.string().min(1).max(4096);
// Meta supplies two independent SDK events. Keep only the fields needed to finish signup.
export const signupLoginSchema = z.object({
  authResponse: z.object({ code, state: state.optional() }),
});
export const signupEventSchema = z.discriminatedUnion("event", [
  z.object({
    type: z.literal("WA_EMBEDDED_SIGNUP"),
    event: z.enum(["FINISH", "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING"]),
    data: z.object({ phone_number_id: sdkId, waba_id: sdkId }),
    state: state.optional(),
  }),
  z.object({
    type: z.literal("WA_EMBEDDED_SIGNUP"),
    event: z.enum(["CANCEL", "ERROR"]),
  }),
]);
export const signupAttemptSchema = z.strictObject({
  attemptId: z.uuid(),
  state,
  expiresAt: z.iso.datetime(),
  appId: sdkId,
  configId: sdkId,
  graphVersion: z.string().regex(/^v\d{1,3}\.\d{1,2}$/),
});

const signup = z.strictObject({
  attemptId: z.uuid(),
  state,
  code,
  wabaId: z.union([sdkId, z.templateLiteral(["waba-", z.uuid()])]),
  phoneNumberId: z.union([sdkId, z.templateLiteral(["phone-", z.uuid()])]),
});
export const connectSchema = z.discriminatedUnion("mode", [
  signup.extend({ mode: z.literal("coexistence") }),
  signup.extend({ mode: z.literal("new"), pin: z.string().regex(/^\d{6}$/) }),
]);

// Synthetic IDs are stable across a retry and never resemble Meta's numeric identifiers.
export function fakeSignup(attemptId: string, mode: Connect["mode"] = "coexistence") {
  return {
    code: `${mode}-${attemptId}`,
    wabaId: `waba-${attemptId}`,
    phoneNumberId: `phone-${attemptId}`,
  };
}

export const challengeSchema = z.strictObject({
  id: z.uuid(),
  phrase: z.string().min(1).max(256),
  expiresAt: z.iso.datetime(),
});
export const templateNameSchema = z.enum([
  "admission_receipt",
  "admission_welcome",
  "payment_receipt",
  "lesson_completed",
  "course_completed",
]);
const reason = z.string().min(1).max(512).nullable();
export const templateSchema = z.strictObject({
  name: templateNameSchema,
  language: z.string().min(1).max(16),
  version: z.int().positive(),
  status: z.enum(["pending", "approved", "rejected", "paused", "disabled"]),
  reason,
});
const webUrl = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return (url.protocol === "https:" || local) && value === `${url.origin}/settings/whatsapp`;
});
export const whatsappStateSchema = z.strictObject({
  schoolName: shortText,
  status: z.enum(["disconnected", "connecting", "connected", "action_needed"]),
  reason,
  displayName: z.string().min(1).max(512).nullable(),
  displayPhone: shortText.nullable(),
  quality: shortText.nullable(),
  lastCheckedAt: z.iso.datetime().nullable(),
  templates: z.array(templateSchema),
  billing: z.enum(["unknown", "missing", "confirmed"]),
  test: z.enum(["pending", "sent", "passed", "failed"]),
  testReason: reason,
  failedCount: z.int().nonnegative(),
  readOnly: z.boolean(),
  driver: z.enum(["fake", "meta"]),
  webUrl,
});

export const messageViewSchema = z
  .strictObject({
    id: z.uuid(),
    studentId: z.uuid(),
    studentName: shortText.optional(),
    createdAt: z.iso.datetime(),
    template: templateNameSchema,
    status: z.enum([
      "queued",
      "skipped",
      "sent",
      "delivered",
      "read",
      "failed",
      "uncertain",
      "historical",
    ]),
    reason,
    paymentId: z.uuid().nullable(),
    canResend: z.boolean(),
  })
  .refine((v) => !v.canResend || v.status === "failed");
export const messagePageSchema = pageOf(messageViewSchema);
export const receiptStatusQuerySchema = z.strictObject({
  paymentIds: z
    .string()
    .max(3699)
    .transform((s) => s.toLowerCase().split(","))
    .pipe(z.array(z.uuid()).min(1).max(100))
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate payments"),
});
export const receiptStatusesSchema = z.strictObject({
  items: z
    .array(
      z
        .strictObject({ paymentId: z.uuid(), message: messageViewSchema.nullable() })
        .refine(({ message, paymentId }) => !message || message.paymentId === paymentId),
    )
    .max(100),
});

const scoped = z.strictObject({ schoolId: z.uuid() });
export const waConnectJobSchema = scoped.extend({ attemptId: z.uuid() });
export const waInboundJobSchema = scoped.extend({ callbackId: z.uuid() });
export const waSendJobSchema = scoped.extend({ messageId: z.uuid() });
export const waHealthJobSchema = scoped.extend({ accountId: z.uuid() });
export const waJobSchema = z.union([
  waConnectJobSchema,
  waInboundJobSchema,
  waSendJobSchema,
  waHealthJobSchema,
]);

export type RequestId = z.infer<typeof requestIdSchema>;
export type Accepted = z.infer<typeof acceptedSchema>;
export type SignupAttempt = z.infer<typeof signupAttemptSchema>;
export type Connect = z.infer<typeof connectSchema>;
export type Challenge = z.infer<typeof challengeSchema>;
export type TemplateName = z.infer<typeof templateNameSchema>;
export type Template = z.infer<typeof templateSchema>;
export type WhatsappState = z.infer<typeof whatsappStateSchema>;
export type MessageView = z.infer<typeof messageViewSchema>;
export type MessagePage = z.infer<typeof messagePageSchema>;
export type ReceiptStatusQuery = z.infer<typeof receiptStatusQuerySchema>;
export type ReceiptStatuses = z.infer<typeof receiptStatusesSchema>;
export type WaConnectJob = z.infer<typeof waConnectJobSchema>;
export type WaInboundJob = z.infer<typeof waInboundJobSchema>;
export type WaSendJob = z.infer<typeof waSendJobSchema>;
export type WaHealthJob = z.infer<typeof waHealthJobSchema>;
export type WaJob = z.infer<typeof waJobSchema>;
