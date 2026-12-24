import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { makeWhatsapp } from "@ds/db/test";
import { sealWhatsapp, whatsappDigest } from "@ds/integrations/whatsapp";
import {
  admittedSchema,
  paymentPageSchema,
  recordedSchema,
  tickResultSchema,
} from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Publish } from "../../plugins/after-commit.js";
import { fixture } from "../owner/fixtures.js";
import { classroom } from "../trainer/fixtures.js";

const start = "2027-01-04T06:00:00+05:30";
const minute = new Date("2027-01-04T00:31:00.000Z");
const publish = vi.fn<Publish>(async () => {});
beforeEach(() => publish.mockClear());
afterEach(() => setTestNow(start));

/** Jobs for WhatsApp messages only. Pushes and receipts have their own tests. */
const sends = () => publish.mock.calls.filter(([job]) => "messageId" in job);
const later = (seconds: number) =>
  setTestNow(new Date(+new Date(start) + seconds * 1000).toISOString());
const messages = (schoolId: string, relatedId?: string) =>
  withSchool(schoolId, (tx) => tx.message.findMany({ where: { direction: "out", relatedId } }));

const a = classroom({ publish });
it("publishes one update per tick for 60 seconds later and none after an undo", async () => {
  const { schoolId } = a;
  // Not connected yet. The lesson is recorded, its message is skipped for good.
  const early = await a.enroll();
  const missed = tickResultSchema.parse(
    (await early.request("POST", "ticks", early.tick(0))).json(),
  );
  expect(await messages(schoolId, missed.tickId)).toMatchObject([
    { status: "skipped", skipReason: "whatsapp_not_connected", generationId: null, attemptNo: 1 },
  ]);
  expect(sends()).toEqual([]);

  const account = await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, now()));
  const r = await a.enroll();
  publish.mockClear();
  const input = r.tick(0);
  const responses = await Promise.all([
    r.request("POST", "ticks", input),
    r.request("POST", "ticks", input),
  ]);
  expect(responses.map((res) => res.statusCode).sort()).toEqual([200, 201]);
  const { tickId } = tickResultSchema.parse(responses[0].json());
  const [message, ...others] = await messages(schoolId, tickId);
  expect(others).toEqual([]);
  const student = await withSchool(schoolId, (tx) =>
    tx.student.findUniqueOrThrow({ where: { id: r.studentId } }),
  );
  expect(message).toMatchObject({
    relatedType: "m7_tick",
    templateName: "lesson_completed",
    templateVersion: 1,
    status: "queued",
    idempotencyKey: `lesson:${tickId}`,
    generationId: account.generationId,
    recipientDigest: whatsappDigest(student.phoneE164, schoolId, "recipient"),
    sendAfter: minute,
  });
  expect(sends()).toEqual([[{ schoolId, messageId: message?.id }, minute]]);

  later(59);
  expect((await r.request("DELETE", `ticks/${tickId}`)).statusCode).toBe(200);
  expect(await messages(schoolId, tickId)).toMatchObject([
    { status: "skipped", skipReason: "undone" },
  ]);
  // Connecting later never released the first student's message.
  expect((await messages(schoolId, missed.tickId))[0]?.status).toBe("skipped");
  // The trainer sees nothing about messages.
  expect(JSON.stringify(responses.map((res) => res.json()))).not.toMatch(/message|whatsapp/i);
});

it("sends both last-lesson updates together and drops the course one when it reopens", async () => {
  const { schoolId } = a;
  const r = await a.enroll(2);
  const first = tickResultSchema.parse((await r.request("POST", "ticks", r.tick(0))).json());
  publish.mockClear();
  const last = tickResultSchema.parse((await r.request("POST", "ticks", r.tick(1, true))).json());
  expect(last.courseCompleted).toBe(true);
  const both = await messages(schoolId, last.tickId);
  expect(both.map((m) => [m.templateName, m.sendAfter]).sort()).toEqual([
    ["course_completed", minute],
    ["lesson_completed", minute],
  ]);
  expect(sends()).toHaveLength(2);
  expect((await r.request("DELETE", `ticks/${first.tickId}`)).statusCode).toBe(200);
  const states = Object.fromEntries(
    (await messages(schoolId, last.tickId)).map((m) => [m.templateName, m.status]),
  );
  expect(states).toEqual({ course_completed: "skipped", lesson_completed: "queued" });
});

it("records nothing for an absence, a move or a refused tick", async () => {
  const { schoolId } = a;
  const r = await a.enroll();
  publish.mockClear();
  const count = async () => (await messages(schoolId)).length;
  const before = await count();
  const [today, tomorrow] = r.sessions;
  const change = (session = today) => ({
    clientRequestId: randomUUID(),
    expectedStartsAt: session?.startsAt.toISOString(),
  });
  const absent = await r.request("POST", `sessions/${today?.id}/absent`, change());
  expect(absent.statusCode).toBe(200);
  const move = {
    ...change(tomorrow),
    action: "move",
    contacted: true,
    date: "2027-01-05",
    slotStart: "17:00",
  };
  const moved = await r.request("POST", `sessions/${tomorrow?.id}/reschedule`, move);
  expect(moved.statusCode).toBe(200);
  const unknown = { ...r.tick(0), lessonId: randomUUID() };
  expect((await r.request("POST", "ticks", unknown)).statusCode).toBe(404);
  expect(await count()).toBe(before);
  expect(sends()).toEqual([]);
});

const b = classroom({ publish });
it("sends a welcome at once but a receipt only through its PDF", async () => {
  const { schoolId } = b;
  await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, now()));
  const r = await b.enroll();
  const [welcome] = await messages(schoolId, r.enrollmentId);
  expect(welcome).toMatchObject({
    relatedType: "m7_admission",
    templateName: "admission_welcome",
    status: "queued",
    sendAfter: now(),
  });
  expect(sends()).toEqual([[{ schoolId, messageId: welcome?.id }]]);
  expect((await b.call("POST", "admissions", r.admission)).statusCode).toBe(200);
  expect(sends()).toHaveLength(1);

  publish.mockClear();
  const input = {
    enrollmentId: r.enrollmentId,
    clientRequestId: randomUUID(),
    amountPaise: 10000,
    mode: "cash",
    paidOn: "2027-01-04",
  };
  const paid = recordedSchema.parse((await b.call("POST", "payments", input)).json());
  expect((await b.call("POST", "payments", input)).statusCode).toBe(200);
  expect(publish.mock.calls).toEqual([[{ schoolId, receiptFileId: paid.originalFileId }]]);
  expect(await messages(schoolId, paid.paymentId)).toMatchObject([
    { relatedType: "m7_payment", templateName: "payment_receipt", status: "queued" },
  ]);
  const page = async () =>
    paymentPageSchema.parse((await b.call("GET", `enrollments/${r.enrollmentId}/payments`)).json());
  // Installed apps call a queued message "delivery disabled", so they get no status now.
  expect((await page()).items[0]?.messageStatus).toBeNull();
  const reason = { reason: "Mistake" };
  expect((await b.call("POST", `payments/${paid.paymentId}/void`, reason)).statusCode).toBe(200);
  expect(await messages(schoolId, paid.paymentId)).toMatchObject([
    { status: "skipped", skipReason: "payment_voided" },
  ]);
  expect((await page()).items[0]?.messageStatus).toBe("skipped");

  // An admission with money sends its receipt instead of a welcome.
  publish.mockClear();
  const firstPayment = { amountPaise: 10000, mode: "upi", paidOn: "2027-01-04" };
  const admission = {
    ...r.admission,
    clientRequestId: randomUUID(),
    slotStart: "09:00",
    student: { ...r.admission.student, phone: "9999980555" },
    firstPayment,
  };
  const admitted = admittedSchema.parse((await b.call("POST", "admissions", admission)).json());
  expect(await messages(schoolId, admitted.enrollmentId)).toEqual([]);
  const own = (await messages(schoolId)).filter((m) => m.studentId === admitted.studentId);
  expect(own).toMatchObject([{ templateName: "admission_receipt", params: { mode: "upi" } }]);
  expect(sends()).toEqual([]);
});

const c = fixture({ publish });
it("settles an unclear WhatsApp event after the owner corrects a phone number", async () => {
  const { schoolId } = c;
  const id = randomUUID();
  const student = await withSchool(schoolId, async (tx) => {
    const account = await makeWhatsapp(tx, schoolId, now());
    await tx.whatsappCallback.create({
      data: {
        id,
        schoolId,
        accountId: account.id,
        generationId: account.generationId ?? "",
        eventKey: `message:${id}`,
        kind: "opt_out",
        status: "failed",
        errorCode: "identity_conflict",
        payloadEnc: sealWhatsapp("{}", schoolId, "callback", id),
      },
    });
    return tx.student.create({
      data: {
        schoolId,
        name: "Asha",
        phoneE164: "+919999980901",
        dob: new Date("2000-01-01"),
        whatsappOptIn: true,
      },
    });
  });
  const edit = (body: object) => c.call("PATCH", `students/${student.id}`, body);
  expect((await edit({ name: "Asha D" })).statusCode).toBe(200);
  expect(publish).not.toHaveBeenCalled();
  expect((await edit({ phone: "9999980902" })).statusCode).toBe(200);
  expect(publish.mock.calls).toEqual([[{ schoolId, callbackId: id }]]);
  expect(
    await withSchool(schoolId, (tx) => tx.whatsappCallback.findUniqueOrThrow({ where: { id } })),
  ).toMatchObject({ status: "pending", errorCode: null });
});
