import { z } from "zod";

export const pushKindSchema = z.enum([
  "new_student",
  "schedule_changed",
  "schedule_failed",
  "receipt_failed",
  "report_failed",
  "message_failed",
  "whatsapp_action_needed",
]);
/** All that a push carries besides its text. The app picks the screen, never an address. */
export const pushDataSchema = z.object({ kind: pushKindSchema });
/** Android shows a push only in a channel that the app created under this name. */
export const pushChannel = "school-updates";
/** Expo spells its tokens in two ways. The part in brackets is opaque. */
export const registerDeviceSchema = z.strictObject({
  expoPushToken: z
    .string()
    .max(256)
    .regex(/^Expo(nent)?PushToken\[[^\s[\]]+\]$/),
});
export const pushJobSchema = z.strictObject({ schoolId: z.uuid(), eventId: z.uuid() });
export type PushKind = z.infer<typeof pushKindSchema>;
export type PushJob = z.infer<typeof pushJobSchema>;
