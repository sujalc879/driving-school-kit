import { expect, it } from "vitest";
import { expiryDateToInstant, instantToExpiryDate, isSchoolReadOnly } from "./schools.ts";
import { meetsMinimumVersion } from "./version.ts";

it("permits writes through the last usable Kolkata day", () => {
  const cutoff = expiryDateToInstant("2026-12-31");
  expect(cutoff?.toISOString()).toBe("2026-12-31T18:30:00.000Z");
  expect(instantToExpiryDate(cutoff)).toBe("2026-12-31");
  expect(isSchoolReadOnly("active", cutoff, new Date("2026-12-31T18:29:59.999Z"))).toBe(false);
  const midnight = new Date("2026-12-31T18:30:00Z");
  expect(isSchoolReadOnly("trial", cutoff, midnight)).toBe(true);
  expect(isSchoolReadOnly("active", null, midnight)).toBe(false);
  expect(isSchoolReadOnly("suspended", null, midnight)).toBe(true);
  expect(isSchoolReadOnly("expired", null, midnight)).toBe(true);
});

it("compares numeric release versions and rejects malformed versions", () => {
  expect(meetsMinimumVersion("0.10.0", "0.9.9")).toBe(true);
  expect(meetsMinimumVersion("1.0.0", "1.0.0")).toBe(true);
  expect(meetsMinimumVersion("1.0.3", "1.0.11")).toBe(false);
  for (const version of ["1.0", "01.0.3", "foo", "1.0.0-dev"])
    expect(meetsMinimumVersion(version, "0.0.0")).toBe(false);
});
