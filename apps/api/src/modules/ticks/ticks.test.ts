import { randomUUID } from "node:crypto";
import { takeReceiptNumber, withSchool } from "@ds/db";
import { tickResultSchema, tickSchema, trainerSchema } from "@ds/shared/contract";
import { setTestNow } from "@ds/shared/time";
import { afterEach, expect, it } from "vitest";
import { skipReason } from "../messages/gate.js";
import { trainerPhone } from "../owner/fixtures.js";
import { classroom } from "../trainer/fixtures.js";
import { tickLesson } from "./service.js";

const a = classroom(),
  b = classroom();
const { schoolId } = a;
afterEach(() => setTestNow("2027-01-04T06:00:00+05:30"));
it("ticks once and undoes the exact tick", async () => {
  const r = await a.enroll(),
    other = await a.enroll(),
    foreign = await b.enroll();
  const input = r.tick(1);
  for (const x of [other, foreign])
    expect((await x.request("POST", "ticks", input)).statusCode).toBe(404);
  const results = await Promise.all([
    r.request("POST", "ticks", input),
    r.request("POST", "ticks", input),
  ]);
  expect(results.map((s) => s.statusCode).sort()).toEqual([200, 201]);
  const result = tickResultSchema.parse(results[0].json());
  expect(results[1].json()).toEqual(result);
  const url = `ticks/${result.tickId}`;
  expect(
    (await r.request("POST", "ticks", { ...input, confirmSecond: true })).json().error.code,
  ).toBe("REQUEST_CONFLICT");
  expect((await r.request("POST", "ticks", r.tick(1))).json().error.code).toBe(
    "LESSON_ALREADY_TICKED",
  );
  for (const x of [other, foreign]) expect((await x.request("DELETE", url)).statusCode).toBe(404);
  expect((await a.call("DELETE", url)).statusCode).toBe(404);
  expect((await r.request("GET", r.path)).json().lessons[1].undo.tickId).toBe(result.tickId);
  setTestNow(new Date(+r.at + 59999).toISOString());
  expect((await r.request("DELETE", url)).statusCode).toBe(200);
  expect((await r.request("POST", "ticks", input)).statusCode).toBe(200);
  expect((await r.request("GET", r.path)).json().done).toBe(0);
  const again = tickResultSchema.parse((await r.request("POST", "ticks", r.tick(1))).json());
  expect((await r.request("DELETE", url)).statusCode).toBe(200);
  expect((await r.request("GET", r.path)).json().done).toBe(1);
  setTestNow(again.undoUntil);
  expect((await r.request("DELETE", `ticks/${again.tickId}`)).json().error.code).toBe(
    "UNDO_EXPIRED",
  );
});
it.each(["free", "clash", "elapsed"])(
  "undoes an owner's tick after reassignment (%s)",
  async (scenario) => {
    const r = await a.enroll();
    const next =
      scenario === "clash"
        ? (await a.enroll(1)).trainerId
        : trainerSchema.parse(
            (
              await a.call("POST", "trainers", {
                name: "Replacement",
                phone: await trainerPhone(),
                temporaryPassword: randomUUID(),
              })
            ).json(),
          ).id;
    if (scenario === "elapsed") {
      await withSchool(schoolId, (tx) =>
        tx.classSession.update({
          where: { id: r.sessions[0]?.id },
          data: { startsAt: new Date(+r.at - 3600000), endsAt: new Date(+r.at - 1800000) },
        }),
      );
    }
    const input = r.tick(0);
    const tick = tickResultSchema.parse((await a.call("POST", "ticks", input)).json());
    const path = `ticks/${tick.tickId}`;
    expect(
      (await a.call("PATCH", `enrollments/${r.enrollmentId}/trainer`, { trainerId: next }))
        .statusCode,
    ).toBe(200);
    expect((await r.request("GET", r.path)).statusCode).toBe(404);
    expect((await r.request("DELETE", path)).statusCode).toBe(404);
    expect((await b.call("DELETE", path)).statusCode).toBe(404);
    expect((await a.call("GET", r.path)).json().lessons[0].undo.tickId).toBe(tick.tickId);
    expect((await a.call("DELETE", path)).statusCode).toBe(200);
    expect((await a.call("DELETE", path)).statusCode).toBe(200);
    expect((await a.call("POST", "ticks", input)).json().tickId).toBe(tick.tickId);
    expect((await a.call("GET", r.path)).json().done).toBe(0);
    const original = await withSchool(schoolId, (tx) =>
      tx.classSession.findFirstOrThrow({
        where: { enrollmentId: r.enrollmentId, generatedFor: new Date("2027-01-04") },
      }),
    );
    expect(original).toMatchObject({
      id: r.sessions[0]?.id,
      status: scenario === "clash" ? "needs_attention" : "scheduled",
      trainerId: scenario === "elapsed" ? r.trainerId : next,
    });
  },
);
it("reverses a three-lesson completion", async () => {
  const r = await a.enroll();
  await withSchool(schoolId, (tx) =>
    tx.whatsappAccount.create({ data: { schoolId, status: "connected" } }),
  );
  const first = tickResultSchema.parse((await r.request("POST", "ticks", r.tick(0))).json());
  expect((await r.request("POST", "ticks", r.tick(1))).json().error.code).toBe(
    "SECOND_LESSON_CONFIRMATION_REQUIRED",
  );
  expect((await r.request("POST", "ticks", r.tick(1, true))).statusCode).toBe(201);
  const final = tickResultSchema.parse((await r.request("POST", "ticks", r.tick(2, true))).json());
  expect(final.courseCompleted).toBe(true);
  const messages = () =>
    withSchool(schoolId, (tx) => tx.message.findMany({ where: { relatedId: final.tickId } }));
  const rows = await messages();
  expect(rows).toHaveLength(2);
  for (const row of rows)
    expect(row).toMatchObject({ status: "queued", sendAfter: new Date(+r.at + 60000) });
  expect(rows.find((m) => m.templateName === "course_completed")?.params).toMatchObject({
    fee_status: "₹500 outstanding",
  });
  expect((await a.call("POST", `trainers/${r.trainerId}/deactivate`, {})).statusCode).toBe(409);
  const sessions = () =>
    withSchool(schoolId, (tx) =>
      tx.classSession.findMany({
        where: { enrollmentId: r.enrollmentId },
        orderBy: { startsAt: "asc" },
      }),
    );
  expect(await sessions()).toMatchObject([
    { status: "completed" },
    { status: "cancelled", cancelCause: "course_completed" },
    { status: "cancelled", cancelCause: "holiday" },
  ]);
  expect((await r.request("GET", r.path)).json().status).toBe("completed");
  expect((await r.request("DELETE", `ticks/${final.tickId}`)).statusCode).toBe(200);
  expect(await sessions()).toMatchObject([
    { status: "completed" },
    { id: r.sessions[1]?.id, status: "scheduled" },
    { status: "cancelled" },
  ]);
  expect((await r.request("GET", r.path)).json()).toMatchObject({ status: "active", done: 2 });
  for (const row of await messages())
    expect(row).toMatchObject({ status: "skipped", skipReason: "undone" });
  const last = (await r.request("POST", "ticks", r.tick(2, true))).json();
  expect((await r.request("DELETE", `ticks/${first.tickId}`)).statusCode).toBe(200);
  expect((await r.request("GET", r.path)).json().status).toBe("active");
  expect(
    await withSchool(schoolId, (tx) =>
      tx.message.findFirst({ where: { relatedId: last.tickId, templateName: "course_completed" } }),
    ),
  ).toMatchObject({ skipReason: "undone" });
});
it("requires explicit selection and confirms extra unscheduled lessons", async () => {
  const r = await a.enroll();
  await withSchool(schoolId, (tx) =>
    tx.classSession.update({
      where: { id: r.sessions[1]?.id },
      data: { startsAt: new Date(+r.at + 7200000), endsAt: new Date(+r.at + 9000000) },
    }),
  );
  expect((await r.request("POST", "ticks", r.tick(0))).json().error.code).toBe(
    "SESSION_SELECTION_REQUIRED",
  );
  expect(
    (await r.request("POST", "ticks", { ...r.tick(0), sessionId: randomUUID() })).statusCode,
  ).toBe(404);
  expect(
    (await r.request("POST", "ticks", { ...r.tick(0), sessionId: r.sessions[1]?.id })).statusCode,
  ).toBe(201);
  const extra = await a.enroll();
  await withSchool(schoolId, (tx) =>
    tx.classSession.update({ where: { id: extra.sessions[0]?.id }, data: { status: "absent" } }),
  );
  expect((await extra.request("POST", "ticks", extra.tick(0))).statusCode).toBe(201);
  expect((await extra.request("POST", "ticks", extra.tick(1))).statusCode).toBe(409);
  expect((await extra.request("POST", "ticks", extra.tick(1, true))).statusCode).toBe(201);
  expect((await extra.request("GET", extra.path)).json().sessions[0].status).toBe("absent");
});
it("enforces the WhatsApp gate at admission age", async () => {
  const r = await a.enroll();
  const student = await withSchool(schoolId, (tx) =>
    tx.student.findUniqueOrThrow({ where: { id: r.studentId } }),
  );
  expect(skipReason(student, r.at, false, true)).toBe("whatsapp_not_connected");
  expect(skipReason(student, r.at, true, false)).toBe("school_read_only");
  expect(skipReason({ ...student, whatsappOptIn: false }, r.at, true, true)).toBe("no_opt_in");
  expect(skipReason({ ...student, optedOutAt: r.at }, r.at, true, true)).toBe("opted_out");
  const minor = {
    ...student,
    dob: new Date("2009-01-05"),
    guardianName: "Guardian",
    guardianPhoneE164: "+919999980999",
    guardianConsentAt: r.at,
  };
  for (const key of ["guardianConsentAt", "guardianName", "guardianPhoneE164"])
    expect(skipReason({ ...minor, [key]: null }, r.at, true, true)).toBe(
      "guardian_consent_required",
    );
  expect(skipReason(minor, r.at, true, true)).toBeNull();
});

it("restores a one-class finish, restricts overrides and counts only valid payments", async () => {
  const r = await a.enroll(1);
  await withSchool(schoolId, async (tx) => {
    const owner = await tx.user.findFirstOrThrow({ where: { role: "owner" } });
    for (const voided of [true, false]) {
      const number = await takeReceiptNumber(tx, schoolId, "2026-27");
      const payment = await tx.payment.create({
        data: {
          schoolId,
          enrollmentId: r.enrollmentId,
          recordedBy: owner.id,
          amountPaise: 1050,
          mode: "cash",
          paidOn: new Date("2027-01-04"),
          receiptNo: `M3/2026-27/${number}`,
          clientRequestId: randomUUID(),
        },
      });
      const event = { schoolId, actorId: owner.id, entity: "payment", entityId: payment.id };
      await tx.auditLog.create({ data: { ...event, action: "create" } });
      await tx.receiptFile.create({ data: { schoolId, paymentId: payment.id, kind: "original" } });
      if (voided) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "void", voidReason: "Test", voidedAt: r.at },
        });
        await tx.receiptFile.create({ data: { schoolId, paymentId: payment.id, kind: "void" } });
        await tx.auditLog.create({ data: { ...event, action: "void" } });
      }
    }
  });
  const receipt = tickResultSchema.parse((await a.call("POST", "ticks", r.tick(0))).json());
  expect(receipt.courseCompleted).toBe(true);
  expect(
    await withSchool(schoolId, (tx) =>
      tx.message.findFirstOrThrow({
        where: { relatedId: receipt.tickId, templateName: "course_completed" },
      }),
    ),
  ).toMatchObject({ params: { fee_status: "₹489.50 outstanding" } });
  const path = `ticks/${receipt.tickId}`;
  expect((await r.request("DELETE", path)).statusCode).toBe(404);
  expect((await a.call("DELETE", path)).statusCode).toBe(200);
  expect((await r.request("GET", r.path)).json()).toMatchObject({
    done: 0,
    status: "active",
    sessions: [{ status: "scheduled" }],
  });
});
it("rechecks holidays and conflicts before restoring the completion snapshot", async () => {
  for (const closed of [false, true]) {
    const school = closed ? b : a;
    const r = await school.enroll(2);
    await r.request("POST", "ticks", r.tick(0));
    const final = tickResultSchema.parse(
      (await r.request("POST", "ticks", r.tick(1, true))).json(),
    );
    const next = r.sessions[1];
    if (!next) throw Error();
    if (closed)
      expect(
        (await school.call("POST", "holidays", { date: "2027-01-05", reason: "Closed" }))
          .statusCode,
      ).toBe(201);
    else {
      const booking = {
        ...r.admission,
        clientRequestId: randomUUID(),
        startDate: "2027-01-05",
        student: { ...r.admission.student, phone: "9999980999" },
      };
      expect((await school.call("POST", "admissions", booking)).statusCode).toBe(201);
    }
    expect((await r.request("DELETE", `ticks/${final.tickId}`)).statusCode).toBe(200);
    const restored = await withSchool(school.schoolId, (tx) =>
      tx.classSession.findUniqueOrThrow({ where: { id: next.id } }),
    );
    expect(restored.status).toBe(closed ? "cancelled" : "needs_attention");
    if (closed) expect(restored.cancelCause).toBe("holiday");
    expect(
      (await r.request("GET", r.path))
        .json()
        .sessions.some((s: { status: string }) => s.status === "scheduled"),
    ).toBe(true);
  }
});
it("rolls the entire transaction back when the last audit cannot be written", async () => {
  const r = await a.enroll(1);
  const identity = await a.app.authCrypto.readAccess(r.token);
  if (!identity) throw Error();
  await expect(
    withSchool(schoolId, async (tx) => {
      const { result } = await tickLesson(tx, tickSchema.parse(r.tick(0)), identity, () => r.at);
      await tx.auditLog.create({
        data: {
          id: result.tickId,
          schoolId,
          actorId: r.trainerId,
          entity: "test",
          entityId: r.enrollmentId,
          action: "create",
        },
      });
    }),
  ).rejects.toMatchObject({ code: "P2002" });
  expect((await r.request("GET", r.path)).json()).toMatchObject({
    done: 0,
    status: "active",
    sessions: [{ status: "scheduled" }],
  });
  expect(
    await withSchool(schoolId, (tx) =>
      tx.message.findMany({ where: { studentId: r.studentId }, select: { templateName: true } }),
    ),
  ).toEqual([{ templateName: "admission_welcome" }]);
});
