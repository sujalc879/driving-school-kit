import { expect, it } from "vitest";
import { type Consent, challengeText, isOptOut, skipReason } from "./whatsapp.ts";

const admission = new Date("2026-12-24T18:30:00Z");
const student: Consent = {
  dob: new Date("2008-12-25"),
  whatsappOptIn: true,
  optedOutAt: null,
  guardianName: null,
  guardianPhoneE164: null,
  guardianConsentAt: null,
};
it("uses the Kolkata birthday at admission for guardian consent", () => {
  expect(skipReason(student, admission, true, true)).toBeNull();
  const yesterday = new Date(+admission - 1);
  const minor = {
    ...student,
    guardianName: "Guardian",
    guardianPhoneE164: "+919999900001",
    guardianConsentAt: yesterday,
  };
  expect(skipReason(minor, yesterday, true, true)).toBeNull();
  for (const key of ["guardianName", "guardianPhoneE164", "guardianConsentAt"]) {
    expect(skipReason({ ...minor, [key]: null }, yesterday, true, true)).toBe(
      "guardian_consent_required",
    );
  }
});
it("requires a writable school, opt-in, no opt-out and a connection together", () => {
  for (let mask = 0; mask < 16; mask++) {
    const writable = !!(mask & 1),
      connected = !!(mask & 2),
      whatsappOptIn = !!(mask & 4),
      optedOutAt = mask & 8 ? null : admission;
    const reason = skipReason(
      { ...student, whatsappOptIn, optedOutAt },
      admission,
      connected,
      writable,
    );
    expect(reason === null).toBe(mask === 15);
    if (writable && optedOutAt) expect(reason).toBe("opted_out");
  }
});
it("matches only a whole opt-out word, ignoring case, spaces and invisible characters", () => {
  for (const text of [
    "STOP",
    " stop\n",
    "S t O p",
    "Un Sub Scribe",
    "बंद",
    " बं द ",
    "\u200eSTOP\u200f",
  ])
    expect(isOptOut(text), text).toBe(true);
  for (const text of [
    "",
    "stop it",
    "please stop",
    "STOPPED",
    "don't stop",
    "बंद करो",
    "unsubscribed",
  ])
    expect(isOptOut(text), text).toBe(false);
});
it("reads a test phrase however it was typed and nothing else", () => {
  for (const text of ["TEST 7K3M-Q9XD", "test7k3mq9xd", " Test 7k3m q9xd. "])
    expect(challengeText(text), text).toBe("TEST7K3MQ9XD");
  for (const text of ["", "TEST", "TEST 7K3M", "Please TEST 7K3M-Q9XD", "7K3M-Q9XD", "STOP"])
    expect(challengeText(text), text).toBeNull();
});
