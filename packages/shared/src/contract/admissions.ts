import { z } from "zod";
import { dateSchema, paiseSchema } from "./owner.ts";
import { paymentFieldsSchema } from "./payments.ts";
import { studentInputSchema } from "./students.ts";
export const slotQuerySchema = z.strictObject({
  trainerId: z.uuid(),
  courseId: z.uuid(),
  startDate: dateSchema,
});
const time = z.string().regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, "Choose a free slot");
export const slotsSchema = z.strictObject({
  dates: z.array(dateSchema),
  slotStarts: z.array(time),
});
export const admissionSchema = slotQuerySchema.extend({
  clientRequestId: z.uuid(),
  student: studentInputSchema,
  slotStart: time,
  firstPayment: paymentFieldsSchema.optional(),
  discountPaise: paiseSchema.default(0),
});
export const admittedSchema = z.strictObject({ studentId: z.uuid(), enrollmentId: z.uuid() });
export type Admission = z.infer<typeof admissionSchema>;
