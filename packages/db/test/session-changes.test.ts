import { randomUUID } from "node:crypto";
import { formatTime, istDate, istInstant } from "@ds/shared";
import { afterAll, beforeEach, expect, it } from "vitest";
import {
  changeSession,
  disconnectDatabase,
  generateSessions,
  reconcileCalendar,
  rescheduleSlots,
  withSchool,
} from "../src/index.js";
import { makeEnrollment, makeStudent, resetTestDb } from "./helpers.js";

const schoolId = randomUUID(),
  at = new Date("2027-01-04T06:00:00+05:30");
const trainerId = randomUUID(),
  courseId = randomUUID();
let number = 0;
beforeEach(async () => {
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

const who = { actorId: trainerId, at };

it("keeps siblings, moved dates and effective times across regeneration", async () => {
  const id = await enrollment(7);
  await run(id);
  const [first, second] = await sessions(id);
  if (!first || !second) throw Error();
  await withSchool(schoolId, async (tx) => {
    const q = await rescheduleSlots(tx, first.id, { mode: "move", date: "2027-01-05" }, at);
    expect(q.slotStarts).not.toContain("07:15");
    expect(q.slotStarts).toContain("07:30");
    await changeSession(
      tx,
      second.id,
      { action: "move", date: "2027-01-05", slotStart: "17:00" },
      who,
    );
    await changeSession(
      tx,
      first.id,
      { action: "daily", effectiveOn: "2027-01-05", slotStart: "08:00" },
      who,
    );
    await reconcileCalendar(tx, trainerId, at);
  });
  await run(id);
  expect((await sessions(id)).map((s) => s.startsAt.toISOString().slice(11, 16))).toEqual([
    "01:30",
    "11:30",
    ...Array(5).fill("02:30"),
  ]);
});

it("excludes only the edited row and respects the enrollment duration up to midnight", async () => {
  const id = await enrollment(7);
  await run(id);
  const [first] = await sessions(id);
  if (!first) throw Error();
  await withSchool(schoolId, async (tx) => {
    await tx.course.update({ where: { id: courseId }, data: { classMinutes: 60 } });
    const date = "2027-01-04";
    const q = await rescheduleSlots(tx, first.id, { mode: "move", date }, at);
    expect(q.slotStarts).toContain("07:15");
    expect(q.slotStarts.at(-1)).toBe("23:30");
    expect(q.slotStarts[0]).toBe("06:00");
    expect(
      (await rescheduleSlots(tx, first.id, { mode: "move", date: "2027-01-10" }, at)).slotStarts,
    ).toEqual([]);
    expect(
      (await rescheduleSlots(tx, first.id, { mode: "move", date: "2027-01-12" }, at)).slotStarts,
    ).not.toContain("07:00");
    expect(
      await changeSession(tx, first.id, { action: "move", date, slotStart: "07:00" }, who),
    ).toBe(false);
    expect(
      await changeSession(tx, first.id, { action: "move", date, slotStart: "07:15" }, who),
    ).toBe(true);
  });
  expect((await sessions(id))[0]).toMatchObject({
    id: first.id,
    generatedFor: first.generatedFor,
    movedFrom: first.startsAt,
    startsAt: istInstant("2027-01-04", "07:15"),
    endsAt: istInstant("2027-01-04", "07:45"),
  });
});

it("changes only eligible intervals beyond the window up to the next change", async () => {
  const id = await enrollment(7);
  await run(id);
  const other = await enrollment(9);
  await run(other);
  const [source] = await sessions(id),
    [neighbor] = await sessions(other);
  if (!source || !neighbor) throw Error();
  await withSchool(schoolId, async (tx) => {
    const daily = (effectiveOn: string, slotStart: string) =>
      changeSession(tx, source.id, { action: "daily", effectiveOn, slotStart }, who);
    expect(await daily("2027-01-12", "07:00")).toBe(false);
    expect(await tx.enrollmentSlotChange.count()).toBe(0);
    await daily("2027-01-16", "10:00");
    const q = await rescheduleSlots(tx, source.id, { mode: "daily", date: "2027-01-12" }, at);
    expect(q.dates).toEqual(["2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15"]);
    expect(q.slotStarts).not.toContain("08:45");
    expect(q.slotStarts).toContain("08:30");
    await daily("2027-01-12", "08:00");
    expect(await daily("2027-01-13", "08:00")).toBe(false);
    await daily("2027-01-12", "08:30");
    expect(await tx.enrollmentSlotChange.count()).toBe(2);
    const logs = await tx.auditLog.findMany({ where: { entity: "enrollment_slot_change" } });
    expect(logs).toHaveLength(3);
    expect(logs.find((l) => l.action === "update")).toMatchObject({
      before: { slotStart: "08:00" },
      after: { slotStart: "08:30" },
    });
    const slots = await rescheduleSlots(tx, neighbor.id, { mode: "move", date: "2027-01-13" }, at);
    expect(slots.slotStarts).not.toContain("08:30");
    expect(slots.slotStarts).toContain("07:00");
    await generateSessions(tx, id, "regenerate", null, istInstant("2027-01-12", "06:00"));
  });
  expect((await sessions(id)).map((s) => formatTime(s.startsAt.toISOString()))).toEqual([
    ...Array(7).fill("7:00 AM"),
    ...Array(4).fill("8:30 AM"),
    ...Array(3).fill("10:00 AM"),
  ]);
});

async function clash(total: number) {
  await run(await enrollment(9, 1));
  const id = await enrollment(9, total);
  expect(await run(id)).toEqual({ scheduled: total, needsAttention: 1 });
  const marker = await withSchool(schoolId, (tx) =>
    tx.classSession.findFirstOrThrow({ where: { enrollmentId: id, status: "needs_attention" } }),
  );
  const booked = await sessions(id);
  const last = booked.at(-1);
  if (!last) throw Error();
  await withSchool(schoolId, (tx) =>
    changeSession(
      tx,
      last.id,
      { action: "move", date: istDate(last.startsAt), slotStart: "15:00" },
      who,
    ),
  );
  return { id, marker, last };
}

it("promotes a full-cap marker by releasing the latest automatic booking and preserves agreed moves", async () => {
  const { id, marker, last } = await clash(3);
  const move = { action: "move", date: "2027-01-04", slotStart: "11:00" } as const;
  await withSchool(schoolId, (tx) => changeSession(tx, marker.id, move, who));
  expect(await run(id)).toEqual({ scheduled: 0, needsAttention: 0 });
  expect(await sessions(id)).toMatchObject([
    { id: marker.id, startsAt: istInstant(move.date, move.slotStart), movedFrom: marker.startsAt },
    { startsAt: istInstant("2027-01-05", "09:00") },
    { id: last.id, startsAt: istInstant("2027-01-07", "15:00") },
  ]);
  const released = await withSchool(schoolId, (tx) =>
    tx.classSession.findFirstOrThrow({ where: { enrollmentId: id, status: "cancelled" } }),
  );
  expect(released).toMatchObject({
    cancelCause: "holiday",
    reason: "Schedule window adjustment",
    startsAt: istInstant("2027-01-06", "09:00"),
  });
  await withSchool(schoolId, (tx) =>
    changeSession(
      tx,
      marker.id,
      { action: "cancel", cause: "trainer_unavailable", reason: "Unavailable" },
      who,
    ),
  );
  expect((await sessions(id)).map((s) => s.id)).toContain(released.id);
});

it("offers no promotion that would displace the only agreed move", async () => {
  const { id, marker, last } = await clash(1);
  const date = "2027-01-04";
  const slots = await withSchool(schoolId, (tx) =>
    rescheduleSlots(tx, marker.id, { mode: "move", date }, at),
  );
  expect(slots.slotStarts).toEqual([]);
  await expect(
    withSchool(schoolId, (tx) =>
      changeSession(tx, marker.id, { action: "move", date, slotStart: "11:00" }, who),
    ),
  ).rejects.toMatchObject({ code: "SLOT_TAKEN" });
  expect(await sessions(id)).toMatchObject([{ id: last.id, movedFrom: last.startsAt }]);
});

it("does not exceed the cap when an elapsed source becomes a future class", async () => {
  const id = await enrollment(7, 1);
  await run(id);
  const [source] = await sessions(id);
  if (!source) throw Error();
  const date = "2027-01-04";
  const later = istInstant(date, "08:00");
  await withSchool(schoolId, async (tx) => {
    await generateSessions(tx, id, "regenerate", null, later);
    await changeSession(
      tx,
      source.id,
      { action: "move", date, slotStart: "08:30" },
      { ...who, at: later },
    );
  });
  expect(await sessions(id)).toMatchObject([
    { id: source.id, startsAt: istInstant(date, "08:30") },
  ]);
});

it("reports each affected trainer only once and reopens a holiday at the effective time", async () => {
  const id = await enrollment(7, 3);
  await run(id);
  const [source, second] = await sessions(id);
  if (!source || !second) throw Error();
  await withSchool(schoolId, async (tx) => {
    const date = new Date("2027-01-05");
    const h = await tx.schoolHoliday.create({ data: { schoolId, date, reason: "Closed" } });
    expect(await reconcileCalendar(tx, trainerId, at)).toEqual([trainerId]);
    expect(await reconcileCalendar(tx, trainerId, at)).toEqual([]);
    await changeSession(
      tx,
      source.id,
      { action: "daily", effectiveOn: "2027-01-05", slotStart: "08:00" },
      who,
    );
    await tx.schoolHoliday.delete({ where: { id: h.id } });
    expect(await reconcileCalendar(tx, trainerId, at)).toEqual([trainerId]);
    expect(await reconcileCalendar(tx, trainerId, at)).toEqual([]);
  });
  expect((await sessions(id))[1]).toMatchObject({
    id: second.id,
    startsAt: istInstant("2027-01-05", "08:00"),
  });
});
