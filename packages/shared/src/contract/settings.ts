import { z } from "zod";
import { phoneSchema } from "./auth.ts";
import { changed, dateSchema, pageOf, shortText } from "./owner.ts";
import { createSchoolSchema } from "./schools.ts";

const editable = z.strictObject({
  name: shortText,
  address: z.string().trim().max(500).nullable(),
  phone: phoneSchema.nullable(),
  receiptPrefix: createSchoolSchema.shape.receiptPrefix,
  workingDays: z
    .array(z.int().min(1).max(7))
    .min(1, "Choose working days")
    .max(7)
    .refine((a) => new Set(a).size === a.length),
});
export const updateSettingsSchema = editable.partial().refine(changed);
export const settingsSchema = editable.extend({
  hasLogo: z.boolean(),
  readOnly: z.boolean(),
  today: dateSchema,
});
export const logoSchema = z.strictObject({
  mimeType: z.enum(["image/png", "image/jpeg"]),
  base64: z.string().min(4).max(699052).base64(),
});
export const updateHolidaySchema = z.strictObject({ reason: shortText });
export const createHolidaySchema = updateHolidaySchema.extend({ date: dateSchema });
export const holidaySchema = createHolidaySchema.extend({ id: z.uuid() });
export const holidaysSchema = pageOf(holidaySchema);
export type Settings = z.infer<typeof settingsSchema>;
export type Logo = z.infer<typeof logoSchema>;
