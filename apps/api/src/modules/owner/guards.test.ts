import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { fakeSignup } from "@ds/shared/contract";
import { expect, it } from "vitest";
import { startSession } from "../auth/session.js";
import { fixture, trainerPhone } from "./fixtures.js";

const { app, schoolId, call } = fixture();
it("guards every owner setup route", async () => {
  const id = randomUUID(),
    phone = await trainerPhone(),
    temporaryPassword = randomUUID();
  const trainer = await withSchool(schoolId, async (tx) => {
    const user = await tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        phoneE164: phone,
        name: "Trainer",
        passwordHash: randomUUID(),
      },
    });
    return startSession(tx, app.authCrypto, user, "android");
  });
  const admin = await app.authCrypto.access({
    schoolId: null,
    role: "admin",
    platform: "web",
    userId: randomUUID(),
    sessionId: randomUUID(),
  });
  const contact = { name: "Test", phone };
  const slot = { courseId: id, trainerId: id, startDate: "2027-01-04" };
  const reads = [
    "collections",
    "fee-reports?view=monthly&period=2026-04",
    `fee-reports/exports/${id}`,
    `fee-reports/exports/${id}/download`,
    `receipt-files/${id}/download`,
    `enrollments/${id}/payments`,
    "settings",
    "settings/logo",
    "courses",
    `courses/${id}`,
    "trainers",
    "holidays",
    "students",
    `students/${id}`,
    "schedule?date=2027-01-04&view=day",
    `free-slots?${new URLSearchParams(slot)}`,
    "whatsapp",
    "whatsapp/failures",
    `whatsapp/receipts?paymentIds=${id}`,
    `students/${id}/messages`,
  ];
  const writes: [Parameters<typeof call>[0], string, object?][] = [
    [
      "POST",
      "payments",
      {
        enrollmentId: id,
        clientRequestId: id,
        amountPaise: 100,
        mode: "cash",
        paidOn: slot.startDate,
      },
    ],
    ["POST", `payments/${id}/void`, { reason: "Error" }],
    ["PATCH", "settings", { name: "New" }],
    ["PUT", "settings/logo", { mimeType: "image/png", base64: "AAAA" }],
    ["DELETE", "settings/logo"],
    ["POST", "courses", { name: "Test", feePaise: 0 }],
    ["PATCH", `courses/${id}`, { name: "Test" }],
    ["POST", "trainers", { ...contact, temporaryPassword }],
    ["PATCH", `trainers/${id}`, contact],
    ["POST", `trainers/${id}/reset-password`, { temporaryPassword }],
    ["POST", `trainers/${id}/deactivate`, {}],
    ["POST", "holidays", { date: slot.startDate, reason: "Test" }],
    ["PATCH", `holidays/${id}`, { reason: "Test" }],
    ["DELETE", `holidays/${id}`],
    [
      "POST",
      "admissions",
      {
        ...slot,
        student: { ...contact, dob: "2001-01-01", whatsappOptIn: false },
        slotStart: "07:00",
        clientRequestId: id,
      },
    ],
    ["PATCH", `students/${id}`, contact],
    ["DELETE", `students/${id}`],
    ["PATCH", `enrollments/${id}/trainer`, { trainerId: id }],
    ["POST", "whatsapp/signup", { clientRequestId: id }],
    [
      "POST",
      "whatsapp/connect",
      { attemptId: id, state: "state", mode: "coexistence", ...fakeSignup(id) },
    ],
    ["POST", "whatsapp/test", { clientRequestId: id }],
    ["POST", `messages/${id}/resend`, { clientRequestId: id }],
  ];
  for (const [method, path, body] of [
    ...reads.map((p) => ["GET", p, undefined] as const),
    [
      "POST",
      "fee-reports/exports",
      { view: "monthly", period: "2026-04", format: "pdf", clientRequestId: id },
    ] as const,
    ...writes,
  ]) {
    expect(
      (
        await app.inject({
          method,
          url: `/v1/owner/${path}`,
          headers: { "x-app-version": "invalid" },
          payload: body,
        })
      ).statusCode,
      path,
    ).toBe(426);
    expect((await call(method, path, body, admin)).statusCode, path).toBe(403);
    const denied = await call(method, path, body, trainer.accessToken);
    expect(denied.statusCode, path).toBe(403);
    expect(denied.body).not.toMatch(/fee|balance|payment/i);
    expect((await call(method, path, body, "")).statusCode, path).toBe(401);
    const injected = body
      ? await call(method, path, { ...body, schoolId })
      : await call(method, `${path + (path.includes("?") ? "&" : "?")}school_id=${schoolId}`);
    expect(injected.statusCode, path).toBe(400);
    if (method === "DELETE")
      expect((await call(method, path, { school_id: schoolId })).statusCode, path).toBe(400);
  }
  for (const planStatus of ["expired", "suspended"] as const) {
    await withSchool(schoolId, (tx) =>
      tx.school.update({ where: { id: schoolId }, data: { planStatus } }),
    );
    for (const [method, path, body] of writes)
      expect((await call(method, path, body)).json().error.code, path).toBe("SCHOOL_READ_ONLY");
    expect((await call("GET", "settings")).json().readOnly).toBe(true);
    expect(await withSchool(schoolId, (tx) => tx.auditLog.count())).toBe(0);
  }
});
