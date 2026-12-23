import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import {
  type Admission,
  admittedSchema,
  courseSchema,
  studentDetailSchema,
  trainerSchema,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { expect, it } from "vitest";
import { fixture, trainerPhone } from "../fixtures.js";
import { admit } from "./service.js";

const a = fixture(),
  b = fixture();
async function setup(s: typeof a = a): Promise<Admission> {
  const course = courseSchema.parse(
    (await s.call("POST", "courses", { name: "City", feePaise: 650000 })).json(),
  );
  const trainer = trainerSchema.parse(
    (
      await s.call("POST", "trainers", {
        name: "Suresh",
        phone: await trainerPhone(),
        temporaryPassword: randomUUID(),
      })
    ).json(),
  );
  return {
    clientRequestId: randomUUID(),
    student: { name: "Ravi", dob: "2000-06-15", phone: "9999980003", whatsappOptIn: false },
    courseId: course.id,
    trainerId: trainer.id,
    startDate: "2027-01-04",
    slotStart: "07:00",
    discountPaise: 50000,
  };
}
const slots = (v: Admission) =>
  `free-slots?trainerId=${v.trainerId}&courseId=${v.courseId}&startDate=${v.startDate}`;
const admitOne = (input: Admission) => a.call("POST", "admissions", input);
it("admits once under retries and competing slot requests", async () => {
  const input = await setup(),
    other = await setup(b);
  const responses = await Promise.all([admitOne(input), admitOne(input)]);
  expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 201]);
  const ids = admittedSchema.parse(responses[0].json());
  expect(responses[1].json()).toEqual(ids);
  await withSchool(a.schoolId, async (tx) => {
    expect(await tx.message.findMany({ select: { templateName: true, skipReason: true } })).toEqual(
      [{ templateName: "admission_welcome", skipReason: "no_opt_in" }],
    );
    expect(await tx.student.count()).toBe(1);
    expect(await tx.enrollment.count()).toBe(1);
    expect(await tx.enrollmentLesson.count()).toBe(25);
    expect(await tx.classSession.count()).toBe(7);
    expect(
      await tx.auditLog.count({
        where: { entity: { in: ["class_session", "enrollment", "student"] } },
      }),
    ).toBe(9);
    for (const count of [
      await tx.payment.count(),
      await tx.receiptFile.count(),
      await tx.receiptCounter.count(),
    ])
      expect(count).toBe(0);
  });
  expect((await b.call("POST", "admissions", input)).statusCode).toBe(404);
  expect((await b.call("GET", slots(input))).statusCode).toBe(404);
  expect((await b.call("GET", "students")).json().items).toEqual([]);
  expect((await b.call("GET", `students?courseId=${input.courseId}`)).statusCode).toBe(404);
  expect(
    (await b.call("POST", "admissions", { ...other, clientRequestId: input.clientRequestId }))
      .statusCode,
  ).toBe(201);
  const path = `students/${ids.studentId}`;
  expect((await b.call("GET", path)).statusCode).toBe(404);
  expect((await b.call("DELETE", path)).statusCode).toBe(404);
  expect((await b.call("PATCH", path, { name: "Other" })).statusCode).toBe(404);
  const reassign = `enrollments/${ids.enrollmentId}/trainer`;
  expect((await b.call("PATCH", reassign, { trainerId: other.trainerId })).statusCode).toBe(404);
  expect((await a.call("PATCH", reassign, { trainerId: other.trainerId })).statusCode).toBe(404);
  const options = (await a.call("GET", slots(input))).json().slotStarts;
  for (const slot of ["06:45", "07:00", "07:15"]) expect(options).not.toContain(slot);
  expect(options).toContain("07:30");
  const attempt = (phone: string) => ({
    ...input,
    clientRequestId: randomUUID(),
    slotStart: "07:30",
    student: { ...input.student, phone },
  });
  const race = await Promise.all([
    admitOne(attempt("9999980004")),
    admitOne(attempt("9999980005")),
  ]);
  expect(race.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  expect(race.find((r) => r.statusCode === 409)?.json().error.code).toBe("SLOT_TAKEN");
  expect((await a.call("GET", "students")).json().items).toHaveLength(2);
  expect((await admitOne(attempt("+919999980003"))).json().error.code).toBe("ALREADY_EXISTS");
  const blocked = await a.call("POST", `trainers/${input.trainerId}/deactivate`, {});
  expect(blocked.json().error.code).toBe("TRAINER_HAS_ACTIVE_STUDENTS");
  const route = `schedule?view=week&date=2027-01-04&trainerId=${input.trainerId}`;
  expect((await b.call("GET", route)).statusCode).toBe(404);
  expect((await a.call("GET", route)).json().items).toHaveLength(12);
  const h = await a.call("POST", "holidays", { date: "2027-01-06", reason: "Closed" });
  expect((await a.call("GET", route)).json().items).toHaveLength(10);
  expect((await a.call("GET", "schedule?date=2027-01-12&view=day")).json().items).toHaveLength(2);
  await a.call("DELETE", `holidays/${h.json().id}`);
  expect((await a.call("GET", route)).json().items).toHaveLength(12);
  expect((await a.call("GET", "schedule?date=2027-01-12&view=day")).json().items).toHaveLength(0);
});
it("copies 25 lessons and freezes the enrollment terms", async () => {
  const value = await setup();
  value.student.phone = "9999980017";
  const ids = admittedSchema.parse((await admitOne(value)).json());
  await a.call("PATCH", `courses/${value.courseId}`, {
    feePaise: 0,
    classMinutes: 45,
    lessons: ["New"],
  });
  const path = `students/${ids.studentId}`;
  const student = studentDetailSchema.parse((await a.call("GET", path)).json());
  expect(student.enrollments[0]).toMatchObject({
    feePaise: 650000,
    slotMinutes: 30,
    balancePaise: 600000,
  });
  expect(student.enrollments[0]?.lessons).toHaveLength(25);
  const other = await setup();
  const target = `enrollments/${ids.enrollmentId}/trainer`;
  expect((await a.call("PATCH", target, { trainerId: other.trainerId })).statusCode).toBe(200);
  expect((await a.call("POST", `trainers/${value.trainerId}/deactivate`, {})).statusCode).toBe(204);
  const query = `students?q=99999%2080017&balanceDue=true&trainerId=${other.trainerId}&courseId=${value.courseId}&status=active`;
  expect((await a.call("GET", query)).json().items).toEqual([
    expect.objectContaining({ id: ids.studentId, balancePaise: 600000 }),
  ]);
});
it("requires guardian details on admission and preserves opt-outs", async () => {
  const input = await setup();
  input.student = { ...input.student, name: "Meera", phone: "9999980018", dob: "2009-06-15" };
  expect((await admitOne(input)).statusCode).toBe(400);
  input.student.guardianName = "Guardian";
  input.student.guardianPhone = "9999980019";
  expect((await admitOne(input)).statusCode).toBe(400);
  input.student.guardianConsent = true;
  expect((await admitOne({ ...input, discountPaise: 650001 })).statusCode).toBe(400);
  const ids = admittedSchema.parse((await admitOne(input)).json());
  await withSchool(a.schoolId, (tx) =>
    tx.student.update({ where: { id: ids.studentId }, data: { optedOutAt: now() } }),
  );
  const path = `students/${ids.studentId}`;
  expect((await a.call("PATCH", path, { dob: "2030-01-01" })).statusCode).toBe(400);
  const edited = await a.call("PATCH", path, { name: "Edited", whatsappOptIn: true });
  expect(edited.json()).toMatchObject({
    guardianPhone: "+919999980019",
    guardianConsentAt: now().toISOString(),
    optedOutAt: now().toISOString(),
    optInAt: now().toISOString(),
  });
});
it("rolls back admission if audit insertion fails", async () => {
  const input = await setup();
  input.student.phone = "9999980020";
  await expect(
    withSchool(a.schoolId, (tx) =>
      admit(tx, input, { schoolId: a.schoolId, actorId: randomUUID(), at: now() }),
    ),
  ).rejects.toThrow();
  expect(
    await withSchool(a.schoolId, (tx) =>
      tx.enrollment.count({ where: { clientRequestId: input.clientRequestId } }),
    ),
  ).toBe(0);
  expect((await a.call("GET", "students?q=9999980020")).json().items).toHaveLength(0);
});

it("checks later dates, unequal lengths and reassignment collisions before committing", async () => {
  const early = await setup(),
    later = await setup();
  early.student.phone = "9999980021";
  later.student.phone = "9999980022";
  later.startDate = "2027-01-09";
  later.slotStart = "07:15";
  await a.call("PATCH", `courses/${early.courseId}`, { classMinutes: 45 });
  const ids = admittedSchema.parse((await admitOne(early)).json());
  expect((await admitOne(later)).statusCode).toBe(201);
  const options = (await a.call("GET", slots({ ...early, trainerId: later.trainerId }))).json()
    .slotStarts;
  expect(options).not.toContain("07:00");
  expect(options).toContain("06:30");
  expect(options).toContain("07:45");
  const change = await a.call("PATCH", `enrollments/${ids.enrollmentId}/trainer`, {
    trainerId: later.trainerId,
  });
  expect(change.json().error.code).toBe("SLOT_TAKEN");
  await withSchool(a.schoolId, async (tx) => {
    expect(
      await tx.classSession.count({
        where: { enrollmentId: ids.enrollmentId, trainerId: early.trainerId },
      }),
    ).toBe(7);
  });
  const deactivated = await a.call("PATCH", `courses/${early.courseId}`, { isActive: false });
  expect(deactivated.statusCode).toBe(200);
  expect((await a.call("GET", slots(early))).statusCode).toBe(404);
  expect((await admitOne(early)).json()).toEqual(ids);
});

it("requires fresh consent after a contact change and preserves opt-outs", async () => {
  const input = await setup();
  input.student = {
    ...input.student,
    phone: "9999980030",
    dob: "2009-06-15",
    guardianName: "Guardian",
    guardianPhone: "9999980031",
    guardianConsent: true,
    whatsappOptIn: true,
  };
  const ids = admittedSchema.parse((await admitOne(input)).json());
  const path = `students/${ids.studentId}`;
  await withSchool(a.schoolId, (tx) =>
    tx.student.update({ where: { id: ids.studentId }, data: { optedOutAt: now() } }),
  );
  const stale = {
    ...input.student,
    phone: "9999980032",
    guardianName: "Other",
    guardianPhone: "9999980033",
  };
  expect((await a.call("PATCH", path, stale)).statusCode).toBe(400);
  const first = await a.call("PATCH", path, { ...stale, confirmNewGuardian: true });
  expect(first.json()).toMatchObject({
    guardianConsentAt: now().toISOString(),
    whatsappOptIn: false,
    optInAt: null,
    optedOutAt: now().toISOString(),
  });
  const next = await a.call("PATCH", path, {
    phone: "9999980034",
    whatsappOptIn: true,
    confirmNewPhone: true,
  });
  expect(next.json()).toMatchObject({
    whatsappOptIn: true,
    optInAt: now().toISOString(),
    optedOutAt: now().toISOString(),
  });
});

it("replays deleted admissions without recreating personal data or blocking another school", async () => {
  const input = await setup();
  input.student.phone = "9999980037";
  const ids = admittedSchema.parse((await admitOne(input)).json());
  const path = `students/${ids.studentId}`;
  expect((await a.call("DELETE", path)).json()).toEqual({ outcome: "deleted" });
  expect(
    (
      await admitOne({
        ...input,
        firstPayment: { mode: "cash", amountPaise: 100, paidOn: "2027-01-04" },
      })
    ).json().error.code,
  ).toBe("REQUEST_CONFLICT");
  const replay = await admitOne(input);
  expect(replay.statusCode).toBe(200);
  expect(replay.json()).toEqual(ids);
  expect((await a.call("GET", path)).statusCode).toBe(404);
  expect((await a.call("GET", "students?q=9999980037")).json().items).toEqual([]);
  const other = await setup(b);
  other.student.phone = input.student.phone;
  other.clientRequestId = input.clientRequestId;
  expect((await b.call("POST", "admissions", other)).statusCode).toBe(201);
  expect((await admitOne({ ...input, clientRequestId: randomUUID() })).statusCode).toBe(201);
});

it("reassigns a clash without overbooking a short course", async () => {
  const input = await setup(),
    target = await setup();
  input.student.phone = "9999980039";
  const { enrollmentId } = admittedSchema.parse((await admitOne(input)).json());
  await withSchool(a.schoolId, async (tx) => {
    const first = await tx.classSession.findFirstOrThrow({
      where: { enrollmentId },
      orderBy: { startsAt: "asc" },
    });
    await tx.classSession.update({ where: { id: first.id }, data: { status: "needs_attention" } });
    await tx.enrollment.update({ where: { id: enrollmentId }, data: { lessonsTotal: 6 } });
  });
  expect(
    (await a.call("PATCH", `enrollments/${enrollmentId}/trainer`, { trainerId: target.trainerId }))
      .statusCode,
  ).toBe(200);
  await withSchool(a.schoolId, async (tx) => {
    const where = { enrollmentId, trainerId: target.trainerId };
    expect(await tx.classSession.count({ where: { ...where, status: "scheduled" } })).toBe(6);
    expect(await tx.classSession.count({ where: { ...where, status: "needs_attention" } })).toBe(1);
  });
});

const paidSchool = fixture();
it("admits with or without money atomically and rejects changed financial intent", async () => {
  const schoolId = paidSchool.schoolId;
  const input = await setup(paidSchool);
  input.student.whatsappOptIn = true;
  const firstPayment = { mode: "cash" as const, amountPaise: 200000, paidOn: "2027-01-04" };
  const post = (data: object) => paidSchool.call("POST", "admissions", data);
  const counts = () =>
    withSchool(schoolId, async (tx) => [
      await tx.student.count(),
      await tx.enrollment.count(),
      await tx.classSession.count(),
      await tx.payment.count(),
      await tx.receiptCounter.count(),
      await tx.receiptFile.count(),
      await tx.message.count(),
      await tx.pushEvent.count(),
      await tx.auditLog.count({ where: { entity: "payment" } }),
    ]);
  await withSchool(schoolId, (tx) =>
    tx.whatsappAccount.create({ data: { schoolId, status: "connected" } }),
  );
  expect(
    (await post({ ...input, firstPayment: { ...firstPayment, amountPaise: 600001 } })).json().error
      .code,
  ).toBe("PAYMENT_EXCEEDS_BALANCE");
  expect(await counts()).toEqual(Array(9).fill(0));
  const paid = { ...input, firstPayment };
  const [one, two] = await Promise.all([post(paid), post(paid)]);
  expect([one.statusCode, two.statusCode].sort()).toEqual([200, 201]);
  const ids = admittedSchema.parse(one.json());
  expect(two.json()).toEqual(ids);
  for (const v of [
    input,
    { ...paid, discountPaise: 0 },
    { ...paid, courseId: randomUUID() },
    { ...input, firstPayment: { ...firstPayment, mode: "upi" } },
  ])
    expect((await post(v)).json().error.code).toBe("REQUEST_CONFLICT");
  expect(
    (
      await paidSchool.call("POST", "payments", {
        ...firstPayment,
        enrollmentId: ids.enrollmentId,
        clientRequestId: input.clientRequestId,
      })
    ).json().error.code,
  ).toBe("REQUEST_CONFLICT");
  const next = {
    ...paid,
    clientRequestId: randomUUID(),
    student: { ...paid.student, phone: "9999980044" },
  };
  expect((await post(next)).json().error.code).toBe("SLOT_TAKEN");
  expect(await counts()).toEqual([1, 1, 7, 1, 1, 1, 1, 1, 1]);
  const message = await withSchool(schoolId, (tx) => tx.message.findFirstOrThrow());
  expect(message).toMatchObject({
    templateName: "admission_receipt",
    relatedType: "m5_payment",
    status: "queued",
    params: { balance: "₹4,000" },
  });
  expect((await paidSchool.call("GET", `students/${ids.studentId}`)).json().balancePaise).toBe(
    400000,
  );
  expect((await paidSchool.call("GET", "students")).json().items[0].balancePaise).toBe(400000);
  expect(
    (await paidSchool.call("POST", `payments/${message.relatedId}/void`, { reason: "Mistake" }))
      .statusCode,
  ).toBe(200);
  expect((await post(paid)).json()).toEqual(ids);
  expect(await withSchool(schoolId, (tx) => tx.message.findMany())).toMatchObject([
    { status: "skipped", skipReason: "payment_voided" },
  ]);
  const unpaid = { ...next, firstPayment: undefined, slotStart: "08:00" };
  expect((await post(unpaid)).statusCode).toBe(201);
  expect((await post({ ...unpaid, firstPayment })).json().error.code).toBe("REQUEST_CONFLICT");
  expect(await counts()).toEqual([2, 2, 14, 1, 1, 2, 2, 2, 2]);
});
