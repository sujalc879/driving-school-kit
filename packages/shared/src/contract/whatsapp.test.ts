import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  connectSchema,
  fakeSignup,
  messageViewSchema,
  permissions,
  receiptStatusesSchema,
  receiptStatusQuerySchema,
  requestIdSchema,
  signupAttemptSchema,
  waJobSchema,
  whatsappStateSchema,
} from "./index.ts";

const id = randomUUID();
const at = "2026-12-24T06:00:00.000Z";
const attempt = {
  attemptId: id,
  state: "one-time",
  expiresAt: at,
  appId: "0",
  configId: "0",
  graphVersion: "v25.0",
};

it("accepts only the owner signup fields for each connection mode", () => {
  expect(permissions.manageWhatsApp).toEqual(["owner"]);
  expect(signupAttemptSchema.parse(attempt)).toEqual(attempt);
  const existing = { attemptId: id, state: attempt.state, mode: "coexistence", ...fakeSignup(id) };
  expect(connectSchema.parse(existing)).toEqual(existing);
  const fresh = { ...existing, ...fakeSignup(id, "new"), mode: "new" };
  expect(connectSchema.parse({ ...fresh, pin: "012345" })).toMatchObject({ pin: "012345" });
  expect(connectSchema.parse({ ...existing, wabaId: "100", phoneNumberId: "200" }).wabaId).toBe(
    "100",
  );
  for (const bad of [
    fresh,
    { ...fresh, pin: "123" },
    { ...existing, pin: "123456" },
    { ...existing, phoneNumberId: "/v1" },
    { ...existing, schoolId: id },
  ])
    expect(connectSchema.safeParse(bad).success).toBe(false);
  expect(requestIdSchema.safeParse({ clientRequestId: id, to: "other" }).success).toBe(false);
  expect(signupAttemptSchema.safeParse({ ...attempt, secret: "hidden" }).success).toBe(false);
});

it("only hands off to the fixed credential-free WhatsApp page", () => {
  const state = {
    schoolName: "Test school",
    status: "disconnected",
    reason: null,
    displayName: null,
    displayPhone: null,
    quality: null,
    lastCheckedAt: null,
    templates: [],
    billing: "unknown",
    test: "pending",
    testReason: null,
    failedCount: 0,
    readOnly: false,
    driver: "fake",
    webUrl: "http://localhost:8084/settings/whatsapp",
  };
  expect(whatsappStateSchema.parse(state)).toEqual(state);
  const webUrl = "https://school.example.test/settings/whatsapp";
  expect(whatsappStateSchema.parse({ ...state, webUrl }).webUrl).toBe(webUrl);
  for (const url of [
    webUrl.replace("https", "http"),
    `${webUrl}?key=token`,
    `${webUrl}#token`,
    `${webUrl}/other`,
    webUrl.replace("//", "//user@"),
  ])
    expect(whatsappStateSchema.safeParse({ ...state, webUrl: url }).success).toBe(false);
  expect(whatsappStateSchema.safeParse({ ...state, businessToken: "hidden" }).success).toBe(false);
});

it("binds receipt delivery states to distinct payment IDs and limits resends to failures", () => {
  const paymentIds = Array.from({ length: 100 }, () => randomUUID());
  expect(receiptStatusQuerySchema.parse({ paymentIds: paymentIds.join(",") })).toEqual({
    paymentIds,
  });
  for (const ids of ["", `${id},`, `${id},${id.toUpperCase()}`, [...paymentIds, id].join(",")])
    expect(receiptStatusQuerySchema.safeParse({ paymentIds: ids }).success).toBe(false);
  const paymentId = randomUUID();
  const message = {
    id,
    studentId: randomUUID(),
    createdAt: at,
    template: "payment_receipt",
    status: "failed",
    reason: "delivery_failed",
    paymentId,
    canResend: true,
  };
  expect(receiptStatusesSchema.parse({ items: [{ paymentId, message }] }).items).toHaveLength(1);
  expect(receiptStatusesSchema.safeParse({ items: [{ paymentId: id, message }] }).success).toBe(
    false,
  );
  for (const status of ["skipped", "historical", "uncertain", "queued", "read"])
    expect(messageViewSchema.safeParse({ ...message, status }).success).toBe(false);
  expect(messageViewSchema.safeParse({ ...message, body: "private" }).success).toBe(false);
});

it("requires one scoped ID per WhatsApp job without a payload", () => {
  for (const key of ["messageId", "attemptId", "accountId", "callbackId"]) {
    const job = { schoolId: randomUUID(), [key]: id };
    expect(waJobSchema.parse(job)).toEqual(job);
    expect(waJobSchema.safeParse({ ...job, token: "private" }).success).toBe(false);
    expect(waJobSchema.safeParse({ [key]: id }).success).toBe(false);
  }
  expect(waJobSchema.safeParse({ schoolId: id, messageId: id, callbackId: id }).success).toBe(
    false,
  );
});
