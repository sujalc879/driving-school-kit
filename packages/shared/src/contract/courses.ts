import { z } from "zod";
import { defaultLessons } from "../lessons.ts";
import { changed, pageOf, paiseSchema, shortText } from "./owner.ts";

const editable = z.strictObject({
  name: shortText,
  feePaise: paiseSchema,
  classMinutes: z.int().min(1).max(1440),
  isActive: z.boolean(),
  lessons: z.array(shortText).min(1).max(500),
});
export const createCourseSchema = editable.extend({
  classMinutes: editable.shape.classMinutes.default(30),
  isActive: z.boolean().default(true),
  lessons: editable.shape.lessons.default(() => [...defaultLessons]),
});
export const updateCourseSchema = editable.partial().refine(changed);
export const courseSchema = editable.extend({ id: z.uuid() });
export const coursesSchema = pageOf(courseSchema);
export type Course = z.infer<typeof courseSchema>;
