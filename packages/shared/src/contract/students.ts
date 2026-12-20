import { z } from "zod";
import { isMinor } from "../calendar.ts";
import { phoneSchema } from "./auth.ts";
import { changed, dateSchema, listSchema, pageOf, paiseSchema, shortText } from "./owner.ts";

const status = z.enum(["active", "completed", "cancelled"]);
const stamp = z.iso.datetime().nullable();
export const studentInputSchema = z.strictObject({
  name: shortText,
  phone: phoneSchema,
  dob: dateSchema,
  whatsappOptIn: z.boolean(),
  address: z.string().trim().max(500).nullish(),
  guardianName: shortText.nullish(),
  guardianPhone: phoneSchema.nullish(),
  guardianConsent: z.boolean().optional(),
});
export function studentAt(day: string) {
  return studentInputSchema.superRefine((s, ctx) => {
    if (s.dob > day)
      ctx.addIssue({
        code: "custom",
        message: "Birth date cannot be in the future",
        path: ["dob"],
      });
    if (isMinor(s.dob, day))
      for (const field of ["guardianName", "guardianPhone", "guardianConsent"] as const)
        if (!s[field])
          ctx.addIssue({
            code: "custom",
            message: "Required for a student under 18",
            path: [field],
          });
  });
}
export const updateStudentSchema = studentInputSchema
  .partial()
  .extend({
    confirmNewPhone: z.literal(true).optional(),
    confirmNewGuardian: z.literal(true).optional(),
  })
  .refine(({ confirmNewPhone, confirmNewGuardian, ...fields }) => changed(fields));
export type StudentEdit = z.infer<typeof updateStudentSchema>;
export const studentListQuerySchema = listSchema.extend({
  q: shortText.optional(),
  trainerId: z.uuid().optional(),
  courseId: z.uuid().optional(),
  status: status.optional(),
  archived: z.stringbool().default(false),
  balanceDue: z.stringbool().optional(),
});
const summary = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  phone: z.string(),
  archivedAt: stamp,
  balancePaise: z.int(),
});
export const studentsSchema = pageOf(summary);
const enrollment = z.strictObject({
  id: z.uuid(),
  trainerId: z.uuid(),
  trainerName: z.string(),
  courseId: z.uuid(),
  courseName: z.string(),
  status,
  startDate: dateSchema,
  slotStart: z.string(),
  slotMinutes: z.int(),
  feePaise: paiseSchema,
  discountPaise: paiseSchema,
  balancePaise: z.int(),
  lessons: z.array(z.strictObject({ seq: z.int(), title: z.string(), completedAt: stamp })),
});
export const studentDetailSchema = summary.extend({
  hasPaymentHistory: z.boolean(),
  dob: dateSchema,
  address: z.string().nullable(),
  guardianName: z.string().nullable(),
  guardianPhone: z.string().nullable(),
  guardianConsentAt: stamp,
  whatsappOptIn: z.boolean(),
  optInAt: stamp,
  optedOutAt: stamp,
  enrollments: z.array(enrollment),
});
export const deleteStudentSchema = z.strictObject({ outcome: z.enum(["archived", "deleted"]) });
export const reassignSchema = z.strictObject({ trainerId: z.uuid() });
export const reassignedSchema = reassignSchema.extend({ enrollmentId: z.uuid() });
export type StudentInput = z.infer<typeof studentInputSchema>;
export type StudentDetail = z.infer<typeof studentDetailSchema>;
