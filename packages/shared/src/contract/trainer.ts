import { z } from "zod";
import { dateSchema, pageOf } from "./owner.ts";

const progress = z.strictObject({
  enrollmentId: z.uuid(),
  studentId: z.uuid(),
  name: z.string(),
  phone: z.string(),
  slotStart: z.string(),
  done: z.int().nonnegative(),
  total: z.int().positive(),
});
const card = progress.extend({
  sessionId: z.uuid(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  status: z.enum(["scheduled", "completed", "absent"]),
});
const context = { serverNow: z.iso.datetime(), readOnly: z.boolean() };
export const todaySchema = pageOf(card).extend({ ...context, day: dateSchema });
export const myStudentsSchema = pageOf(progress);
export const attentionSchema = pageOf(
  card.extend({
    trainerId: z.uuid(),
    trainerName: z.string(),
    status: z.literal("needs_attention"),
  }),
);
export const generationSchema = z.strictObject({
  scheduled: z.int().nonnegative(),
  needsAttention: z.int().nonnegative(),
});
const undo = z.strictObject({ tickId: z.uuid(), undoUntil: z.iso.datetime() });
export const checklistSchema = progress.extend({
  ...context,
  status: z.enum(["active", "completed"]),
  sessions: z.array(card),
  lessons: z.array(
    z.strictObject({
      id: z.uuid(),
      seq: z.int(),
      title: z.string(),
      completedAt: z.iso.datetime().nullable(),
      undo: undo.nullable(),
    }),
  ),
});
export const undoResultSchema = z.strictObject({ enrollmentId: z.uuid(), lessonId: z.uuid() });
export const tickSchema = undoResultSchema.extend({
  clientRequestId: z.uuid(),
  sessionId: z.uuid().optional(),
  confirmSecond: z.boolean(),
});
export const tickResultSchema = undo.extend({
  ...undoResultSchema.shape,
  serverNow: z.iso.datetime(),
  completedAt: z.iso.datetime(),
  courseCompleted: z.boolean(),
});
export type Tick = z.infer<typeof tickSchema>;
export type TickResult = z.infer<typeof tickResultSchema>;
export type Checklist = z.infer<typeof checklistSchema>;
export type ClassCard = z.infer<typeof card>;
export type StudentProgress = z.infer<typeof progress>;
