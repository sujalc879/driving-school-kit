import type { Student } from "@ds/db";
import { dateOnly, isMinor, istDate } from "@ds/shared";
export function skipReason(
  student: Student,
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
