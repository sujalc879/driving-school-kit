import { z } from "zod";
import { emailSchema, newPasswordSchema, phoneSchema } from "./auth.ts";
import { whatsappStateSchema } from "./whatsapp.ts";

export const planStatusSchema = z.enum(["trial", "active", "expired", "suspended"]);
export type PlanStatus = z.infer<typeof planStatusSchema>;
const name = z.string().trim().min(1, "Enter a name").max(120);
const expiryDate = z.iso.date().nullable();
const receiptPrefix = z
  .string()
  .trim()
  .min(1)
  .max(16)
  .regex(/^[A-Za-z0-9-]+$/, "Use letters, numbers or a hyphen");
export const createSchoolSchema = z.strictObject({
  name,
  receiptPrefix,
  planStatus: planStatusSchema,
  expiryDate,
  owner: z
    .strictObject({
      name,
      email: emailSchema.optional(),
      phone: phoneSchema.optional(),
      temporaryPassword: newPasswordSchema,
    })
    .refine((owner) => owner.email || owner.phone, {
      message: "Enter an owner email or phone",
      path: ["email"],
    }),
});
export const updateSchoolSchema = z
  .strictObject({
    planStatus: planStatusSchema.optional(),
    expiryDate: expiryDate.optional(),
  })
  .refine((update) => update.planStatus !== undefined || update.expiryDate !== undefined, {
    message: "Provide a plan status or expiry date",
  });
export const schoolIdParamsSchema = z.strictObject({ id: z.uuid() });
export const schoolListQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export const schoolSummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  receiptPrefix: z.string(),
  planStatus: planStatusSchema,
  expiryDate,
  readOnly: z.boolean(),
});
/** The admin's list also shows which schools need help with WhatsApp. */
export const schoolListItemSchema = schoolSummarySchema.extend({
  whatsapp: whatsappStateSchema.shape.status,
});
export const schoolListSchema = z.strictObject({
  items: z.array(schoolListItemSchema),
  nextCursor: z.string().nullable(),
});
export const createSchoolResponseSchema = z.strictObject({
  school: schoolSummarySchema,
  ownerId: z.uuid(),
});
export const updateSchoolProfileSchema = z.strictObject({ name });
export const schoolProfileSchema = z.strictObject({ name: z.string(), readOnly: z.boolean() });
/** Why an owner can't make changes. A separate answer, because installed apps refuse new fields. */
export const schoolAccessSchema = z.strictObject({
  readOnly: z.boolean(),
  reason: z.enum(["expired", "suspended"]).nullable(),
  /** The last day the plan covered, once it has passed. */
  lastUsableDate: expiryDate,
});
export type SchoolSummary = z.infer<typeof schoolSummarySchema>;
export type SchoolList = z.infer<typeof schoolListSchema>;
export type SchoolProfile = z.infer<typeof schoolProfileSchema>;
export type SchoolAccess = z.infer<typeof schoolAccessSchema>;
