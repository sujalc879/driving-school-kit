import { z } from "zod";
import { newPasswordSchema, phoneSchema } from "./auth.ts";
import { changed, pageOf, shortText } from "./owner.ts";

const contact = z.strictObject({ name: shortText, phone: phoneSchema });
export const resetTrainerSchema = z.strictObject({ temporaryPassword: newPasswordSchema });
export const createTrainerSchema = contact.extend(resetTrainerSchema.shape);
export const updateTrainerSchema = contact.partial().refine(changed);
export const trainerSchema = contact.extend({
  id: z.uuid(),
  isActive: z.boolean(),
  activeEnrollmentCount: z.int().nonnegative(),
});
export const trainersSchema = pageOf(trainerSchema);
export type Trainer = z.infer<typeof trainerSchema>;
