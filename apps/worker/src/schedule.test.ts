import { randomUUID } from "node:crypto";
import { disconnectDatabase, withSchool } from "@ds/db";
import { makeEnrollment, makeStudent, resetTestDb } from "@ds/db/test";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { delivered } from "./push/fixtures.js";
import { alertOwner, generateForEnrollment, scheduleNightly } from "./schedule.js";

beforeEach(async () => {
  await resetTestDb();
  // Monday, 00:30 in India, while UTC is still Sunday.
  setTestNow("2027-01-03T19:00:00Z");
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

async function fixture() {
  const schoolId = randomUUID();
  return withSchool(schoolId, async (tx) => {
    await tx.school.create({ data: { id: schoolId, name: "Worker", receiptPrefix: "JOB" } });
    const student = await makeStudent(tx, schoolId, "+919999970001");
    const trainer = await tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        name: "Test",
        phoneE164: "+919999970002",
        passwordHash: randomUUID(),
      },
    });
    const course = await tx.course.create({ data: { schoolId, name: "Test", feePaise: 1 } });
    const e = await makeEnrollment(tx, {
      schoolId,
      studentId: student.id,
      trainerId: trainer.id,
      courseId: course.id,
    });
    return {
      schoolId,
      trainerId: trainer.id,
      enrollmentId: e.id,
      studentId: student.id,
    };
  });
}

const retry = { attempts: 3, backoff: { type: "exponential", delay: 30000 }, removeOnFail: false };

it("rolls seven working days once and enqueues ID-only jobs with a stable IST date", async () => {
  const { schoolId, enrollmentId } = await fixture();
  const job = { schoolId, enrollmentId };
  const add = vi.fn(async () => undefined);
  await scheduleNightly({ add });
  await scheduleNightly({ add });
  expect(add).toHaveBeenCalledTimes(2);
  expect(add.mock.calls[0]).toEqual(add.mock.calls[1]);
  expect(add).toHaveBeenCalledWith(
    "schedule.generate",
    job,
    expect.objectContaining({ ...retry, jobId: `${schoolId}-${enrollmentId}-2027-01-04` }),
  );
  const results = await Promise.all([generateForEnrollment(job), generateForEnrollment(job)]);
  expect(results.map((r) => r?.scheduled).sort()).toEqual([0, 7]);
  expect(
    await withSchool(schoolId, (tx) =>
      tx.auditLog.count({ where: { entity: "class_session", actorId: null } }),
    ),
  ).toBe(7);
  expect(await generateForEnrollment({ schoolId: randomUUID(), enrollmentId })).toBeUndefined();
  expect(await generateForEnrollment({ schoolId, enrollmentId: randomUUID() })).toBeUndefined();
});

it("skips archived, stale and read-only targets", async () => {
  const { schoolId, enrollmentId, studentId, trainerId } = await fixture();
  const job = { schoolId, enrollmentId };
  await withSchool(schoolId, (tx) =>
    tx.student.update({ where: { id: studentId }, data: { archivedAt: now() } }),
  );
  expect(await generateForEnrollment(job)).toBeUndefined();
  await withSchool(schoolId, async (tx) => {
    await tx.student.update({ where: { id: studentId }, data: { archivedAt: null } });
    await tx.user.update({ where: { id: trainerId }, data: { isActive: false } });
  });
  expect(await generateForEnrollment(job)).toBeUndefined();
  await withSchool(schoolId, async (tx) => {
    await tx.user.update({ where: { id: trainerId }, data: { isActive: true } });
    await tx.school.update({ where: { id: schoolId }, data: { planExpiresAt: now() } });
  });
  expect(await generateForEnrollment(job)).toBeUndefined();
  expect(await withSchool(schoolId, (tx) => tx.classSession.count())).toBe(0);
});

it("alerts the owner once per student and night when planning fails", async () => {
  const { schoolId, enrollmentId } = await fixture();
  const owner = await withSchool(schoolId, (tx) =>
    tx.user.create({
      data: {
        schoolId,
        name: "Owner",
        role: "owner",
        email: "test-owner@example.test",
        passwordHash: randomUUID(),
      },
    }),
  );
  const alert = (day: string) => alertOwner({ schoolId, enrollmentId }, day);
  const events = () =>
    withSchool(schoolId, (tx) =>
      tx.pushEvent.findMany({ where: { kind: "schedule_failed" }, orderBy: { createdAt: "asc" } }),
    );
  await Promise.all([alert("2027-01-04"), alert("2027-01-04")]);
  const [event, ...others] = await events();
  expect(others).toEqual([]);
  expect(await delivered(schoolId, event?.id ?? "")).toEqual([
    {
      to: owner.id,
      kind: "schedule_failed",
      title: "Schedule needs attention",
      body: "Classes for Test student could not be planned.",
    },
  ]);
  await alert("2027-01-05");
  expect(await events()).toHaveLength(2);
});
