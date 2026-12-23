import { z } from "zod";
import { dateSchema, pageOf, paiseSchema, shortText } from "./owner.ts";

const fields = z.strictObject({
  amountPaise: z.int32().positive(),
  mode: z.enum(["cash", "upi"]),
  paidOn: dateSchema,
  upiRef: shortText.optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export const paymentFieldsSchema = fields.refine(
  (v) => v.mode === "upi" || v.upiRef === undefined,
  { message: "Only UPI payments can have a reference", path: ["upiRef"] },
);
export const recordPaymentSchema = paymentFieldsSchema.safeExtend({
  enrollmentId: z.uuid(),
  clientRequestId: z.uuid(),
});
const number = z.string().regex(/^[A-Za-z0-9-]{1,16}\/\d{4}-\d{2}\/\d{4,}$/);
export const recordedSchema = z.strictObject({
  enrollmentId: z.uuid(),
  paymentId: z.uuid(),
  receiptNo: number,
  originalFileId: z.uuid(),
});
export const voidPaymentSchema = z.strictObject({ reason: shortText });
export const voidedSchema = z.strictObject({
  paymentId: z.uuid(),
  voidFileId: z.uuid(),
  voidedAt: z.iso.datetime(),
});
export const fileStateSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["original", "void"]),
  renderStatus: z.enum(["pending", "ready", "failed"]),
  missingInputs: z.boolean(),
});
export const paymentItemSchema = fields.extend({
  id: z.uuid(),
  receiptNo: number,
  status: z.enum(["valid", "void"]),
  voidReason: z.string().nullable(),
  voidedAt: z.iso.datetime().nullable(),
  files: z.array(fileStateSchema),
  messageStatus: z.enum(["queued", "skipped"]).nullable(),
});
const totals = {
  feePaise: paiseSchema,
  discountPaise: paiseSchema,
  paidPaise: paiseSchema,
  balancePaise: paiseSchema,
};
export const paymentPageSchema = pageOf(paymentItemSchema).extend({
  ...totals,
  studentId: z.uuid(),
  studentName: shortText,
  courseName: shortText,
  archived: z.boolean(),
  status: z.enum(["active", "completed", "cancelled"]),
  today: dateSchema,
  readOnly: z.boolean(),
});
const total = z.int().nonnegative();
export const collectionsSchema = z.strictObject({
  today: dateSchema,
  todayPaise: total,
  monthPaise: total,
  outstandingPaise: total,
});
const filename = z.string().regex(/^[a-zA-Z0-9_-]+\.pdf$/);
export const downloadSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    filename,
    kind: z.literal("local"),
    base64: z.string().min(4).max(11184812).base64(),
  }),
  z.strictObject({
    filename,
    kind: z.literal("s3"),
    url: z.url({ protocol: /^https$/ }),
    expiresAt: z.iso.datetime(),
  }),
]);
export const receiptInputSchema = z
  .strictObject({
    version: z.literal(1),
    origin: z.enum(["admission", "payment"]),
    schoolName: shortText,
    address: z.string().max(500).nullable(),
    studentName: shortText,
    courseName: shortText,
    ...totals,
  })
  .refine(
    (v) => v.feePaise - v.discountPaise - v.paidPaise === v.balancePaise,
    "Inconsistent receipt totals",
  );
export const receiptJobSchema = z.strictObject({ schoolId: z.uuid(), receiptFileId: z.uuid() });
export type ReceiptJob = z.infer<typeof receiptJobSchema>;
export type ReceiptInput = z.infer<typeof receiptInputSchema>;
export type PaymentFields = z.infer<typeof paymentFieldsSchema>;
export type RecordPayment = z.infer<typeof recordPaymentSchema>;
export type Recorded = z.infer<typeof recordedSchema>;
export type Voided = z.infer<typeof voidedSchema>;
export type PaymentPage = z.infer<typeof paymentPageSchema>;
export type PaymentItem = z.infer<typeof paymentItemSchema>;
export type FileState = z.infer<typeof fileStateSchema>;
export type Collections = z.infer<typeof collectionsSchema>;
export type Download = z.infer<typeof downloadSchema>;
