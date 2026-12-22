import { z } from "zod";

export {
  emptyQuerySchema,
  ownerIdSchema,
  permissions,
  tickResultSchema,
  tickSchema,
  undoResultSchema,
} from "@ds/shared/contract";
export const snapshot = z.strictObject({
  enrollmentId: z.uuid(),
  lessonId: z.uuid(),
  sessionId: z.uuid().nullable(),
  courseCompleted: z.boolean(),
  cancelled: z.array(
    z.strictObject({ id: z.uuid(), status: z.enum(["scheduled", "needs_attention"]) }),
  ),
});
