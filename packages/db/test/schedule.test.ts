import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  disconnectDatabase,
  freeSlots,
  generateSessions,
  reconcileCalendar,
  withSchool,
} from "../src/index.js";
import { makeEnrollment, makeStudent, resetTestDb } from "./helpers.js";

const schoolId = randomUUID(),
  at = new Date("2027-01-04T06:00:00+05:30");
const trainerId = randomUUID(),
  courseId = randomUUID();
let number = 0;
beforeAll(async () => {
  await resetTestDb();
  await withSchool(schoolId, async (tx) => {
    await tx.school.create({ data: { id: schoolId, name: "Schedule", receiptPrefix: "M3" } });
    await tx.user.create({
      data: {
        id: trainerId,
        schoolId,
        name: "Trainer",
        role: "trainer",
        passwordHash: randomUUID(),
        phoneE164: "+919999930002",
      },
    });
    await tx.course.create({ data: { id: courseId, schoolId, name: "Course", feePaise: 100 } });
    await tx.courseLesson.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        schoolId,
        courseId,
        seq: i + 1,
        title: "Test",
      })),
    });
  });
});
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});
function enrollment(hour: number, total = 25) {
  return withSchool(schoolId, async (tx) => {
    const student = await makeStudent(tx, schoolId, `+9199999${40000 + number++}`);
    const e = await makeEnrollment(tx, { schoolId, courseId, trainerId, studentId: student.id });
    await tx.enrollment.update({
      where: { id: e.id },
      data: { slotStart: new Date(Date.UTC(1970, 0, 1, hour)), lessonsTotal: total },
    });
    return e.id;
  });
}
const run = (id: string) =>
  withSchool(schoolId, (tx) => generateSessions(tx, id, "regenerate", null, at));
const sessions = (enrollmentId: string) =>
  withSchool(schoolId, (tx) =>
    tx.classSession.findMany({
      where: { enrollmentId, status: "scheduled" },
      orderBy: { startsAt: "asc" },
    }),
  );
it("generates seven eligible dates once and caps remaining lessons", async () => {
  const id = await enrollment(7);
  const results = await Promise.all([run(id), run(id)]);
  expect(results.map((r) => r.scheduled).sort()).toEqual([0, 7]);
  const rows = await sessions(id);
  expect(rows.map((s) => s.startsAt.getUTCDate())).toEqual([4, 5, 6, 7, 8, 9, 11]);
  expect(rows[0]?.startsAt.toISOString()).toBe("2027-01-04T01:30:00.000Z");
  expect(
    await withSchool(schoolId, (tx) => tx.auditLog.count({ where: { entity: "class_session" } })),
  ).toBe(7);
  const slots = await withSchool(schoolId, (tx) =>
    freeSlots(tx, { trainerId, courseId, startDate: "2027-01-18" }, at),
  );
  expect(slots.slotStarts).not.toContain("07:00");
  expect(slots.slotStarts).not.toContain("06:45");
  expect(slots.slotStarts).toContain("07:30");
  const short = await enrollment(8, 3);
  await withSchool(schoolId, (tx) =>
    tx.enrollmentLesson.create({
      data: { schoolId, enrollmentId: short, seq: 1, title: "Done", completedAt: at },
    }),
  );
  expect((await run(short)).scheduled).toBe(2);
  expect((await run(short)).scheduled).toBe(0);
  const clash = await enrollment(7);
  expect(await run(clash)).toEqual({ scheduled: 0, needsAttention: 7 });
  expect(await run(clash)).toEqual({ scheduled: 0, needsAttention: 0 });
});
it("restores a holiday without duplicating a date or exceeding the cap", async () => {
  const id = await enrollment(9, 2);
  await run(id);
  const original = await sessions(id);
  const date = new Date("2027-01-05");
  async function toggle(add: boolean) {
    await withSchool(schoolId, async (tx) => {
      if (add) await tx.schoolHoliday.create({ data: { schoolId, date, reason: "Closed" } });
      else await tx.schoolHoliday.deleteMany({ where: { date } });
      await reconcileCalendar(tx, trainerId, at);
    });
  }
  for (let i = 0; i < 2; i++) {
    await toggle(true);
    expect((await sessions(id)).map((s) => s.startsAt.getUTCDate())).toEqual([4, 6]);
    await toggle(false);
    expect((await sessions(id)).map((s) => s.id)).toEqual(original.map((s) => s.id));
  }
});
it("protects manual cancellations, moves, absences and inactive enrollments", async () => {
  const id = await enrollment(10);
  await run(id);
  const rows = await sessions(id);
  await withSchool(schoolId, async (tx) => {
    await tx.classSession.update({ where: { id: rows[0]?.id }, data: { status: "absent" } });
    await tx.classSession.update({
      where: { id: rows[1]?.id },
      data: { status: "cancelled", cancelCause: "manual" },
    });
    await tx.classSession.update({
      where: { id: rows[2]?.id },
      data: {
        movedFrom: rows[2]?.startsAt,
        startsAt: new Date("2027-01-12T06:30Z"),
        endsAt: new Date("2027-01-12T07:00Z"),
      },
    });
    await reconcileCalendar(tx, trainerId, at);
  });
  expect((await sessions(id)).map((s) => s.startsAt.getUTCDate())).toEqual([7, 8, 9, 11, 12]);
  await withSchool(schoolId, (tx) =>
    tx.enrollment.update({ where: { id }, data: { status: "completed" } }),
  );
  expect((await run(id)).scheduled).toBe(0);
});

it("honors a changed working week and skips elapsed starts without rewriting history", async () => {
  const id = await enrollment(5, 3);
  await run(id);
  const rows = await sessions(id);
  expect(rows.map((s) => s.startsAt.toISOString())).toEqual([
    "2027-01-04T23:30:00.000Z",
    "2027-01-05T23:30:00.000Z",
    "2027-01-06T23:30:00.000Z",
  ]);
  await withSchool(schoolId, async (tx) => {
    await tx.school.update({ where: { id: schoolId }, data: { workingDays: [2, 4] } });
    await reconcileCalendar(tx, trainerId, at);
  });
  expect((await sessions(id)).map((s) => s.generatedFor?.getUTCDate())).toEqual([5, 7, 12]);
  await withSchool(schoolId, async (tx) => {
    await tx.school.update({ where: { id: schoolId }, data: { workingDays: [1, 2, 3, 4, 5, 6] } });
    await reconcileCalendar(tx, trainerId, at);
  });
  expect((await sessions(id)).map((s) => s.id)).toEqual(rows.map((s) => s.id));
});

it("fills two real bookings despite a clash and keeps the marker idempotent", async () => {
  const blocker = await enrollment(11, 1);
  await run(blocker);
  const id = await enrollment(11, 2);
  expect(await run(id)).toEqual({ scheduled: 2, needsAttention: 1 });
  const booked = await sessions(id);
  expect(booked.map((s) => s.startsAt.getUTCDate())).toEqual([5, 6]);
  expect(await run(id)).toEqual({ scheduled: 0, needsAttention: 0 });
  await withSchool(schoolId, (tx) => reconcileCalendar(tx, trainerId, at));
  expect(await sessions(id)).toEqual(booked);
  expect(
    await withSchool(schoolId, (tx) =>
      tx.classSession.count({ where: { enrollmentId: id, status: "needs_attention" } }),
    ),
  ).toBe(1);
});
