import { type PushKind, pushDataSchema, type Role } from "@ds/shared/contract";

// A push names only its kind. The app decides where each kind leads.
const screens = {
  owner: {
    message_failed: "/(owner)/home",
    whatsapp_action_needed: "/(owner)/settings/whatsapp",
    receipt_failed: "/(owner)/home",
    report_failed: "/(owner)/fees",
    schedule_failed: "/(owner)/schedule",
  },
  trainer: {
    new_student: "/(trainer)/my-students",
    schedule_changed: "/(trainer)/today",
  },
} as const satisfies Partial<Record<Role, Partial<Record<PushKind, string>>>>;
type Screen =
  | (typeof screens)["owner"][keyof (typeof screens)["owner"]]
  | (typeof screens)["trainer"][keyof (typeof screens)["trainer"]];

/** The screen for a tapped push, or the person's first screen if it isn't meant for them. */
export function pushScreen(data: unknown, role: "owner" | "trainer"): Screen {
  const { success, data: push } = pushDataSchema.safeParse(data);
  const known: Partial<Record<PushKind, Screen>> = screens[role];
  const home = role === "owner" ? "/(owner)/home" : "/(trainer)/today";
  return (success && known[push.kind]) || home;
}
