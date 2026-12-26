import { expect, it } from "vitest";
import { recorded } from "./redact.js";

it("keeps what explains a change", () => {
  const change = {
    planStatus: "expired",
    expiryDate: "2026-12-08",
    fields: ["phone", "address"],
    amountPaise: 200000,
    receiptNo: "DEMO/2026-27/0001",
    completed: false,
    error: "meta_131026",
    trainerId: "dc500000-0000-4000-8001-000000000001",
    reason: null,
    cancelled: [{ id: "dc500000-0000-4000-8001-000000000002", status: "scheduled" }],
  };
  expect(recorded(change)).toEqual(change);
  // Lesson ticks and class changes store a digest instead of a snapshot.
  for (const value of ["a".repeat(64), null, undefined, 7, true, ["a"]])
    expect(recorded(value)).toBeNull();
});

it("hides anything that looks like a secret, by name or by value", () => {
  const secret = "do-not-show-this";
  const named = [
    "token",
    "businessToken",
    "business_token_enc",
    "businessTokenEnc",
    "payloadEnc",
    "refreshToken",
    "clientSecret",
    "password",
    "passwordHash",
    "refreshHash",
    "recipientDigest",
    "phrase",
    "pin",
    "Authorization",
    "cookie",
    "signature",
    "credentials",
  ];
  const values = [
    `v1.${"Ab9_".repeat(8)}.tag`,
    "ExponentPushToken[abcdefghijklmnop]",
    "ExpoPushToken[abcdefghijklmnop]",
    "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln",
    "f".repeat(64),
    "-----BEGIN PRIVATE KEY-----",
  ];
  const text = JSON.stringify(
    recorded({
      ...Object.fromEntries(named.map((name) => [name, secret])),
      deep: { list: [{ token: secret }, ...values] },
      note: values[1],
    }),
  );
  expect(text).not.toContain(secret);
  for (const value of values) expect(text).not.toContain(value);
  expect(text.match(/"Hidden"/g)).toHaveLength(named.length + 1 + values.length + 1);
});

it("limits what one entry can send", () => {
  const long = recorded({ note: "x".repeat(5000), list: Array(500).fill(1) });
  expect(String(long?.note)).toHaveLength(500);
  expect(long?.list).toHaveLength(50);
  let deep: Record<string, unknown> = { end: true };
  for (let i = 0; i < 20; i++) deep = { deep };
  expect(JSON.stringify(recorded(deep))).toContain("…");
});
