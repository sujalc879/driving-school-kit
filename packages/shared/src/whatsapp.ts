import { dateOnly, isMinor, istDate } from "./calendar.ts";
import type { TemplateName, WaJob } from "./contract/whatsapp.ts";

export type Consent = {
  dob: Date;
  optedOutAt: Date | null;
  whatsappOptIn: boolean;
  guardianName: string | null;
  guardianPhoneE164: string | null;
  guardianConsentAt: Date | null;
};
export function skipReason(
  student: Consent,
  admission: Date,
  connected: boolean,
  writable: boolean,
) {
  if (!writable) return "school_read_only";
  if (student.optedOutAt) return "opted_out";
  if (!student.whatsappOptIn) return "no_opt_in";
  if (
    isMinor(dateOnly(student.dob), istDate(admission)) &&
    !(student.guardianName && student.guardianPhoneE164 && student.guardianConsentAt)
  )
    return "guardian_consent_required";
  return connected ? null : "whatsapp_not_connected";
}

export function whatsappDestination(job: WaJob) {
  if ("messageId" in job) return { task: "whatsapp.send", jobId: `send-${job.messageId}` };
  if ("callbackId" in job) return { task: "whatsapp.inbound", jobId: `inbound-${job.callbackId}` };
  if ("attemptId" in job) return { task: "whatsapp.connect", jobId: `connect-${job.attemptId}` };
  return { task: "whatsapp.health", jobId: `health-${job.accountId}` };
}

export const studentMessageTypes = ["m7_payment", "m7_admission", "m7_tick"] as const;

export const templateLabel: Record<TemplateName, string> = {
  admission_receipt: "Admission receipt",
  admission_welcome: "Welcome",
  payment_receipt: "Payment receipt",
  lesson_completed: "Lesson update",
  course_completed: "Course completed",
};

// Compare the whole text. Ignore case, spaces and invisible formatting characters.
const optOutWords = ["stop", "unsubscribe", "बंद"];
export function isOptOut(text: string) {
  return optOutWords.includes(
    text
      .normalize("NFC")
      .replace(/[\s\p{Cf}]+/gu, "")
      .toLowerCase(),
  );
}

/** Read an owner test phrase, ignoring case, spaces and punctuation. Other text gives null. */
export function challengeText(text: string) {
  const compact = text
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return /^TEST[A-Z0-9]{8}$/.test(compact) ? compact : null;
}
