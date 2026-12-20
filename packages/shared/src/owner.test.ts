import { expect, it } from "vitest";
import {
  createCourseSchema,
  studentAt,
  updateCourseSchema,
  updateSettingsSchema,
} from "./contract/index.ts";
import { formatDate, formatINR, formatTime, istDate, parsePaise, workingDates } from "./index.ts";

it("uses integer paise and Indian grouping", () => {
  expect(parsePaise("123456.05")).toBe(12345605);
  expect(formatINR(12345605)).toBe("₹1,23,456.05");
  expect(formatINR(650000)).toBe("₹6,500");
  for (const v of ["1.123", "-1", "12e2", "21474836.48"]) expect(() => parsePaise(v)).toThrow();
});
it("uses IST working dates and skips holidays", () => {
  expect(workingDates("2027-01-04", [1, 3], ["2027-01-06"], 2)).toEqual([
    "2027-01-04",
    "2027-01-11",
  ]);
  expect(istDate(new Date("2027-01-03T18:30Z"))).toBe("2027-01-04");
  expect(formatTime("2027-01-04T01:30Z")).toBe("7:00 AM");
  expect(formatDate("2027-01-04")).toBe("04 Jan 2027");
  for (const workingDays of [[], [1, 1], [0]])
    expect(updateSettingsSchema.safeParse({ workingDays }).success).toBe(false);
});
it("requires guardian consent through the day before the eighteenth birthday", () => {
  const v = { phone: "99999 80001", name: "Test", dob: "2009-01-05", whatsappOptIn: false };
  const schema = studentAt("2027-01-04");
  expect(schema.safeParse(v).success).toBe(false);
  const minor = { ...v, guardianName: "Test", guardianPhone: "99999 80004", guardianConsent: true };
  expect(schema.parse(minor).guardianPhone).toBe("+919999980004");
  for (const dob of ["2027-01-05", "2008-02-31"])
    expect(schema.safeParse({ ...minor, dob }).success).toBe(false);
  expect(studentAt("2027-01-05").parse(v).phone).toBe("+919999980001");
});
it("defaults new courses only", () => {
  expect(createCourseSchema.parse({ name: "Test", feePaise: 0 }).lessons).toHaveLength(25);
  expect(updateCourseSchema.parse({ isActive: false })).toEqual({ isActive: false });
  expect(updateCourseSchema.safeParse({ lessons: [" "] }).success).toBe(false);
});
