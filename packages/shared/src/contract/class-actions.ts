import { z } from "zod";
import { slotsSchema } from "./admissions.ts";
import { dateSchema, shortText } from "./owner.ts";
export const slotSearchSchema = z.strictObject({
  mode: z.enum(["move", "daily"]),
  date: dateSchema,
});
export const sourceSchema = z.strictObject({
  clientRequestId: z.uuid(),
  expectedStartsAt: z.iso.datetime(),
});
const contacted = sourceSchema.extend({ contacted: z.literal(true) });
const slotStart = slotsSchema.shape.slotStarts.element;
export const changeSlotsSchema = slotsSchema.extend({
  effectiveSlot: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});
export const changeSchema = z.discriminatedUnion("action", [
  contacted.extend({ action: z.literal("move"), date: dateSchema, slotStart }),
  contacted.extend({
    action: z.literal("daily"),
    effectiveOn: dateSchema,
    expectedSlot: changeSlotsSchema.shape.effectiveSlot.unwrap(),
    slotStart,
  }),
  contacted.extend({
    action: z.literal("cancel"),
    cause: z.enum(["trainer_unavailable", "manual"]),
    reason: shortText,
  }),
]);
export const actionResultSchema = z.strictObject({ enrollmentId: z.uuid(), sessionId: z.uuid() });
export type SlotSearch = z.infer<typeof slotSearchSchema>;
export type Change = z.infer<typeof changeSchema>;
export type Source = z.infer<typeof sourceSchema>;
