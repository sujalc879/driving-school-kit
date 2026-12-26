import { randomUUID } from "node:crypto";
import {
  changeSession,
  disconnectDatabase,
  generateSessions,
  type Prisma,
  withSchool,
} from "@ds/db";
import { makeStudent, resetTestDb } from "@ds/db/test";
import { formatINR } from "@ds/shared";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { type ConnectedSchool, connectedSchool, nextPhone } from "../whatsapp/fixtures.js";
import { addEvent, delivered, readEvent } from "./fixtures.js";

beforeEach(async () => {
  await resetTestDb();
  // Monday morning in India.
  setTestNow("2027-01-04T06:00:00+05:30");
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const feePaise = 654_300;
const paidPaise = 321_000;

/** A student with real money and a week of classes at 7:00 AM. */
async function lessons(school: ConnectedSchool, name = "Ravi", startDate = "2026-12-08") {
  const student = await school.student({ name });
  const { enrollmentId } = student;
  await school.within(async (tx) => {
    await tx.enrollment.update({
      where: { id: enrollmentId },
      data: { feePaise, discountPaise: 4_300, startDate: new Date(startDate) },
    });
    await generateSessions(tx, enrollmentId, "admission", school.ownerId, now());
  });
  const payment = await school.payment(student, paidPaise);
  const sessions = await school.within((tx) =>
    tx.classSession.findMany({ where: { enrollmentId }, orderBy: { startsAt: "asc" } }),
  );
  return { ...student, payment, sessions };
}

/** Change a class exactly as the API does, with the same time and actor on both entries. */
async function change(
  school: ConnectedSchool,
  sessionId: string,
  enrollmentId: string,
  input: Parameters<typeof changeSession>[2],
) {
  const at = now();
  await school.within((tx) => changeSession(tx, sessionId, input, { actorId: school.ownerId, at }));
  return addEvent(school.schoolId, school.trainerId, "schedule_changed", {
    entity: "class_action",
    entityId: randomUUID(),
    action: input.action,
    actorId: school.ownerId,
    before: "digest",
    after: { enrollmentId, sessionId },
    at,
  });
}

it("tells a trainer who and when, and never puts money or a phone number in a push", async () => {
  const school = await connectedSchool();
  const { schoolId, trainerId, ownerId } = school;
  const ravi = await lessons(school);
  const meera = await lessons(school, "Meera", "2027-01-20");
  const [first, second, third] = ravi.sessions;
  if (!first || !second || !third) throw Error("Missing classes");
  const said: string[] = [];
  const tell = async (eventId: string) => {
    const pushes = await delivered(schoolId, eventId);
    expect(pushes.every((p) => p.to === trainerId)).toBe(true);
    const text = pushes.map((p) => `${p.title} · ${p.body}`);
    said.push(...text);
    return text;
  };
  const enrolled = (id: string, data: Partial<Prisma.AuditLogUncheckedCreateInput> = {}) => ({
    entity: "enrollment",
    entityId: id,
    action: "create",
    actorId: ownerId,
    ...data,
  });

  const joined = (id: string) => addEvent(schoolId, trainerId, "new_student", enrolled(id));
  expect(await tell(await joined(meera.enrollmentId))).toEqual([
    "New student · Meera, daily 7:00 AM from 20 Jan 2027",
  ]);
  // Ravi's course already began, for example after a reassignment.
  expect(await tell(await joined(ravi.enrollmentId))).toEqual([
    "New student · Ravi, daily 7:00 AM",
  ]);

  const move = { action: "move", date: "2027-01-06", slotStart: "18:00" } as const;
  const movedId = await change(school, second.id, ravi.enrollmentId, move);
  expect(await tell(movedId)).toEqual(["Class moved · Ravi, 06 Jan 2027, 6:00 PM"]);
  const cancel = { action: "cancel", cause: "manual", reason: "Call me on 9999912345" } as const;
  const cancelledId = await change(school, first.id, ravi.enrollmentId, cancel);
  expect(await tell(cancelledId)).toEqual(["Class cancelled · Ravi, 04 Jan 2027, 7:00 AM"]);
  const daily = { action: "daily", effectiveOn: "2027-01-11", slotStart: "09:30" } as const;
  const dailyId = await change(school, third.id, ravi.enrollmentId, daily);
  expect(await tell(dailyId)).toEqual(["New daily time · Ravi, daily 9:30 AM from 11 Jan 2027"]);

  const calendar =
    "Schedule changed · The school changed its holidays or working days. Check your classes.";
  for (const [entity, action] of [
    ["school", "update"],
    ["school_holiday", "create"],
    ["school_holiday", "delete"],
  ] as const) {
    const source = { entity, action, entityId: schoolId, actorId: ownerId };
    expect(await tell(await addEvent(schoolId, trainerId, "schedule_changed", source))).toEqual([
      calendar,
    ]);
  }
  const regenerated = enrolled(ravi.enrollmentId, { action: "regenerate" });
  expect(await tell(await addEvent(schoolId, trainerId, "schedule_changed", regenerated))).toEqual([
    "Schedule changed · The classes of Ravi were planned again.",
  ]);

  // The former trainer learns that something changed, but nothing about the student.
  const next = await school.within((tx) =>
    tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        name: "Next",
        phoneE164: nextPhone(),
        passwordHash: randomUUID(),
      },
    }),
  );
  await school.within(async (tx) => {
    await tx.enrollment.update({
      where: { id: ravi.enrollmentId },
      data: { trainerId: next.id },
    });
  });
  const reassigned = enrolled(ravi.enrollmentId, {
    action: "update",
    before: { trainerId },
    after: { trainerId: next.id },
  });
  expect(await tell(await addEvent(schoolId, trainerId, "schedule_changed", reassigned))).toEqual([
    "Schedule changed · Open the app to see your classes.",
  ]);

  const phones = [ravi.phoneE164, meera.phoneE164, "99999"];
  const amounts = [feePaise, paidPaise, feePaise - 4_300 - paidPaise].map(formatINR);
  expect(said).toHaveLength(10);
  for (const text of said) {
    expect(text).not.toMatch(/₹|rupee|fee|paid|payment|balance|due|discount|receipt/i);
    for (const secret of [...phones, ...amounts, cancel.reason]) expect(text).not.toContain(secret);
  }
});

it("tells an owner what needs attention without an amount, phone number or reason", async () => {
  const school = await connectedSchool();
  const { schoolId, ownerId } = school;
  const ravi = await lessons(school);
  const message = await school.message(ravi, { status: "failed", errorCode: "meta_131026" });
  const receipt = await school.message(ravi, {
    templateName: "payment_receipt",
    relatedType: "m7_payment",
    relatedId: ravi.payment.id,
    status: "failed",
    errorCode: "meta_131026",
  });
  const said: string[] = [];
  for (const [kind, entity, entityId, text] of [
    [
      "message_failed",
      "message",
      message.id,
      "WhatsApp message needs attention · Lesson update for Ravi",
    ],
    [
      "message_failed",
      "message",
      receipt.id,
      "WhatsApp message needs attention · Payment receipt for Ravi",
    ],
    [
      "whatsapp_action_needed",
      "whatsapp_account",
      school.account.id,
      "WhatsApp needs attention · Messages to students may not go out. Open WhatsApp settings.",
    ],
    [
      "receipt_failed",
      "receipt_file",
      ravi.payment.fileId,
      "Receipt needs attention · The PDF of receipt TMS/2026-27/0001 is not available.",
    ],
    [
      "report_failed",
      "report_export",
      randomUUID(),
      "Report needs attention · The fee report could not be exported. Try again.",
    ],
    [
      "schedule_failed",
      "enrollment",
      ravi.enrollmentId,
      "Schedule needs attention · Classes for Ravi could not be planned.",
    ],
  ] as const) {
    const after = { error: "meta_131026", reason: "billing_missing" };
    const eventId = await addEvent(schoolId, ownerId, kind, {
      entity,
      entityId,
      action: kind,
      after,
    });
    const pushes = await delivered(schoolId, eventId);
    expect(pushes).toMatchObject([{ to: ownerId, kind }]);
    expect(pushes.map((p) => `${p.title} · ${p.body}`)).toEqual([text]);
    said.push(text);
  }
  for (const text of said) {
    expect(text).not.toMatch(/₹|131026|billing/);
    for (const secret of [ravi.phoneE164, formatINR(feePaise), formatINR(paidPaise)])
      expect(text).not.toContain(secret);
  }
});

it("tells nobody who may no longer know", async () => {
  const school = await connectedSchool();
  const { schoolId, trainerId, ownerId } = school;
  const ravi = await lessons(school);
  const [session] = ravi.sessions;
  const joined = { entity: "enrollment", entityId: ravi.enrollmentId, action: "create" };
  const moved = {
    entity: "class_action",
    entityId: randomUUID(),
    action: "move",
    actorId: ownerId,
    after: { enrollmentId: ravi.enrollmentId, sessionId: session?.id ?? "" },
  };
  async function refused(reason: string, eventId: string) {
    expect(await delivered(schoolId, eventId), reason).toEqual([]);
    expect(await readEvent(schoolId, eventId)).toMatchObject({
      status: "skipped",
      reason,
      claimedAt: null,
      recordedAt: null,
    });
  }
  const trainer = (source: Parameters<typeof addEvent>[3], kind = "schedule_changed") =>
    addEvent(schoolId, trainerId, kind, source);

  await refused("own_change", await trainer({ ...moved, actorId: trainerId }));
  // An alert reaches only the owner, and only about the record it names.
  const alert = { entity: "message", entityId: randomUUID(), action: "message_failed" };
  await refused("not_for_recipient", await trainer(alert, "message_failed"));
  for (const wrong of [
    { ...alert, entity: "student" },
    { ...alert, action: "resend" },
  ])
    await refused("not_for_recipient", await addEvent(schoolId, ownerId, "message_failed", wrong));
  // An owner never gets a trainer's push, whoever made the change.
  const automatic = { ...moved, actorId: null };
  await refused(
    "not_for_recipient",
    await addEvent(schoolId, ownerId, "schedule_changed", automatic),
  );
  for (const wrong of [
    { ...moved, after: { note: "no ids" } },
    { ...moved, entity: "payment" },
    { ...joined, action: "update", before: { trainerId: ownerId } },
  ])
    await refused("not_for_recipient", await trainer(wrong));
  await refused("not_for_recipient", await trainer(moved, "new_student"));

  // Someone else teaches Ravi by the time the push is ready.
  const waiting = [await trainer(moved), await trainer(joined, "new_student")];
  const next = await school.within(async (tx) => {
    const { id } = await tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        name: "Next",
        phoneE164: nextPhone(),
        passwordHash: randomUUID(),
      },
    });
    await tx.enrollment.update({ where: { id: ravi.enrollmentId }, data: { trainerId: id } });
    return id;
  });
  for (const eventId of waiting) await refused("no_longer_assigned", eventId);
  const archived = await addEvent(schoolId, next, "new_student", joined);
  await school.within((tx) =>
    tx.student.update({ where: { id: ravi.id }, data: { archivedAt: now() } }),
  );
  await refused("no_longer_assigned", archived);

  const holiday = { entity: "school_holiday", entityId: randomUUID(), action: "create" };
  const inactive = await trainer(holiday);
  const set = (data: Prisma.SchoolUpdateInput) =>
    school.within((tx) => tx.school.update({ where: { id: schoolId }, data }));
  await set({ planExpiresAt: now() });
  await refused("school_read_only", await trainer(holiday));
  await set({ planExpiresAt: null, planStatus: "suspended" });
  await refused("school_read_only", await trainer(holiday));
  await set({ planStatus: "active" });
  await school.within((tx) =>
    tx.user.update({ where: { id: trainerId }, data: { isActive: false } }),
  );
  await refused("recipient_inactive", inactive);
});

it("shortens long names", async () => {
  const school = await connectedSchool();
  const { enrollmentId } = await lessons(school, "R".repeat(120), "2027-01-20");
  const source = { entity: "enrollment", entityId: enrollmentId, action: "create" };
  const eventId = await addEvent(school.schoolId, school.trainerId, "new_student", source);
  const [push] = await delivered(school.schoolId, eventId);
  expect(push?.body).toBe(`${"R".repeat(59)}…, daily 7:00 AM from 20 Jan 2027`);
});

it("never reaches into another school", async () => {
  const school = await connectedSchool();
  const other = await connectedSchool();
  const foreign = await lessons(other, "Foreign student");
  // A record ID of another school finds nothing here, so its name can't leak.
  const source = { entity: "enrollment", entityId: foreign.enrollmentId, action: "create" };
  const eventId = await addEvent(school.schoolId, school.trainerId, "new_student", source);
  expect(await delivered(school.schoolId, eventId)).toEqual([]);
  const failed = {
    entity: "enrollment",
    entityId: foreign.enrollmentId,
    action: "schedule_failed",
  };
  const alert = await addEvent(school.schoolId, school.ownerId, "schedule_failed", failed);
  expect(await delivered(school.schoolId, alert)).toMatchObject([
    { to: school.ownerId, body: "Classes for one student could not be planned." },
  ]);
  // Nor can a job name one school and the event of another.
  await withSchool(other.schoolId, (tx) => makeStudent(tx, other.schoolId, nextPhone()));
  const theirs = await addEvent(other.schoolId, other.trainerId, "new_student", source);
  expect(await delivered(school.schoolId, theirs)).toEqual([]);
  expect(await readEvent(other.schoolId, theirs)).toMatchObject({ status: "pending" });
});
