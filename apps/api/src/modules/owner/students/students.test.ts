import { randomUUID } from "node:crypto";
import { takeReceiptNumber, withSchool } from "@ds/db";
import { admittedSchema, courseSchema, trainerSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { expect, it } from "vitest";
import { fixture, trainerPhone } from "../fixtures.js";

const { call, schoolId } = fixture();
it("archives payment history and audits unpaid deletion", async () => {
  const course = courseSchema.parse(
    (await call("POST", "courses", { name: "Car", feePaise: 50000 })).json(),
  );
  const trainer = trainerSchema.parse(
    (
      await call("POST", "trainers", {
        name: "Trainer",
        phone: await trainerPhone(),
        temporaryPassword: randomUUID(),
      })
    ).json(),
  );
  for (const [i, kind] of ["valid", "void", "unpaid"].entries()) {
    const res = await call("POST", "admissions", {
      clientRequestId: randomUUID(),
      courseId: course.id,
      trainerId: trainer.id,
      startDate: "2027-01-04",
      slotStart: "08:00",
      student: { name: kind, dob: "2000-01-01", phone: `999998001${i}`, whatsappOptIn: false },
    });
    const { studentId, enrollmentId } = admittedSchema.parse(res.json());
    const path = `students/${studentId}`;
    if (kind !== "unpaid")
      await withSchool(schoolId, async (tx) => {
        const { id: recordedBy } = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
        const no = await takeReceiptNumber(tx, schoolId, "2026-27");
        const payment = await tx.payment.create({
          data: {
            schoolId,
            enrollmentId,
            amountPaise: 50000,
            receiptNo: `M3/2026-27/${String(no).padStart(4, "0")}`,
            recordedBy,
            clientRequestId: randomUUID(),
            mode: "cash",
            paidOn: new Date("2027-01-04"),
          },
        });
        const event = { schoolId, actorId: recordedBy, entity: "payment", entityId: payment.id };
        await tx.auditLog.create({ data: { ...event, action: "create" } });
        await tx.receiptFile.create({
          data: { schoolId, paymentId: payment.id, kind: "original" },
        });
        if (kind === "void") {
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: "void", voidReason: "Test correction", voidedAt: now() },
          });
          await tx.auditLog.create({ data: { ...event, action: "void" } });
          await tx.receiptFile.create({ data: { schoolId, paymentId: payment.id, kind: "void" } });
        }
      });
    expect((await call("DELETE", path)).json().outcome).toBe(
      kind === "unpaid" ? "deleted" : "archived",
    );
    const detail = await call("GET", path);
    if (kind === "unpaid") expect(detail.statusCode).toBe(404);
    else {
      expect(detail.json().archivedAt).toBe(now().toISOString());
      expect(detail.json().balancePaise).toBe(kind === "valid" ? 0 : 50000);
      expect(detail.json().enrollments[0].status).toBe("cancelled");
    }
  }
  const archived = await call("GET", "students?archived=true&balanceDue=true");
  expect(archived.json().items).toEqual([expect.objectContaining({ name: "void" })]);
  await withSchool(schoolId, async (tx) => {
    expect(await tx.classSession.count({ where: { status: "scheduled" } })).toBe(0);
    expect(await tx.payment.count()).toBe(2);
    expect(await tx.receiptFile.count()).toBe(3);
    expect(await tx.auditLog.count({ where: { action: "delete" } })).toBe(9);
  });
});

it("clears the WhatsApp identity with the old phone and keeps an earlier opt-out", async () => {
  const at = now();
  const student = await withSchool(schoolId, (tx) =>
    tx.student.create({
      data: {
        schoolId,
        name: "Asha",
        phoneE164: "+919999980071",
        dob: new Date("2000-01-01"),
        whatsappOptIn: true,
        optInAt: at,
        optedOutAt: at,
        waUserId: "IN.100",
        waWabaId: "waba-1",
      },
    }),
  );
  const read = () =>
    withSchool(schoolId, (tx) => tx.student.findUniqueOrThrow({ where: { id: student.id } }));
  const edit = (body: object) => call("PATCH", `students/${student.id}`, body);
  expect((await edit({ name: "Asha D" })).statusCode).toBe(200);
  expect(await read()).toMatchObject({ waUserId: "IN.100", waWabaId: "waba-1", optedOutAt: at });
  const moved = { phone: "9999980072", whatsappOptIn: true, confirmNewPhone: true };
  expect((await edit(moved)).json()).toMatchObject({
    whatsappOptIn: true,
    optedOutAt: at.toISOString(),
  });
  expect(await read()).toMatchObject({ waUserId: null, waWabaId: null, optedOutAt: at });
});
