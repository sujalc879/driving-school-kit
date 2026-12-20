import type { PlanStatus } from "./contract/schools.ts";

const kolkata = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function expiryDateToInstant(date: string | null): Date | null {
  if (date === null) return null;
  // Expiry begins at the following midnight in Kolkata.
  return new Date(Date.parse(`${date}T00:00:00+05:30`) + 86_400_000);
}

export function instantToExpiryDate(instant: Date | null): string | null {
  return instant === null ? null : kolkata.format(instant.getTime() - 1);
}

export function isSchoolReadOnly(status: PlanStatus, expiresAt: Date | null, at: Date): boolean {
  return status === "suspended" || status === "expired" || (expiresAt !== null && at >= expiresAt);
}
