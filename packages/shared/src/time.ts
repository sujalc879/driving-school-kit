import { z } from "zod";

const instant = z.iso.datetime({ offset: true });
const kolkataDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
let testInstant: string | null = null;

export function now(): Date {
  if (process.env.NODE_ENV === "test" && testInstant !== null) return new Date(testInstant);
  if (process.env.NODE_ENV === "development") {
    const override = process.env.CLOCK_OVERRIDE?.trim();
    if (override) {
      if (!instant.safeParse(override).success) {
        throw new Error("CLOCK_OVERRIDE must be an ISO timestamp with an explicit time zone");
      }
      return new Date(override);
    }
  }
  return new Date();
}

export function today(): string {
  return kolkataDate.format(now());
}

export function setTestNow(iso: string | null): void {
  if (process.env.NODE_ENV !== "test") throw new Error("setTestNow requires NODE_ENV=test");
  testInstant = iso === null ? null : instant.parse(iso);
}
