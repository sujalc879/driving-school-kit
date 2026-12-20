import { z } from "zod";
import { dateSchema, listSchema, pageOf } from "./owner.ts";
export const scheduleQuerySchema = listSchema.extend({
  date: dateSchema,
  view: z.enum(["day", "week"]),
  trainerId: z.uuid().optional(),
});
export const scheduleSchema = pageOf(
  z.strictObject({
    id: z.uuid(),
    enrollmentId: z.uuid(),
    studentId: z.uuid(),
    studentName: z.string(),
    trainerId: z.uuid(),
    trainerName: z.string(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    status: z.enum(["scheduled", "completed", "absent", "needs_attention"]),
  }),
);
