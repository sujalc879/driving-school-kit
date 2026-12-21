import { randomUUID } from "node:crypto";
import { disconnectDatabase, withSchool } from "@ds/db";
import { makeEnrollment, makeStudent, resetTestDb } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordPush } from "./push.js";
import { alertOwner, generateForEnrollment, recoverPushes, scheduleNightly } from "./schedule.js";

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
    const source = await tx.auditLog.create({
      data: { schoolId, entity: "enrollment", entityId: e.id, action: "create" },
    });
    const push = await tx.pushEvent.create({
      data: { schoolId, recipientId: trainer.id, kind: "new_student", sourceId: source.id },
    });
    return {
      schoolId,
      trainerId: trainer.id,
      eventId: push.id,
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

it("recovers pending events and stale claims, and records one outcome outside the transaction", async () => {
  const { schoolId, eventId, trainerId } = await fixture();
  const job = { schoolId, eventId };
  const add = vi.fn(async () => undefined);
  const queue = { add, getJob: async () => undefined };
  const fake = new FakePush();
  const send = vi.spyOn(fake, "send").mockImplementationOnce(async (event) => {
    expect(
      await withSchool(schoolId, (tx) =>
        tx.pushEvent.count({ where: { id: eventId, status: "processing" } }),
      ),
    ).toBe(1);
    fake.records.set(event.eventId, event);
  });
  await recordPush({ schoolId: randomUUID(), eventId }, fake);
  await recoverPushes(queue);
  expect(add).toHaveBeenCalledWith(
    "push.send",
    job,
    expect.objectContaining({ ...retry, jobId: eventId }),
  );
  add.mockClear();
  await withSchool(schoolId, (tx) =>
    tx.pushEvent.update({
      where: { id: eventId },
      data: { status: "processing", claimedAt: now() },
    }),
  );
  await recoverPushes(queue);
  await recordPush(job, fake);
  expect(add).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  setTestNow("2027-01-03T19:02:00Z");
  await recoverPushes(queue);
  expect(add).toHaveBeenCalledTimes(1);
  await Promise.all([recordPush(job, fake), recordPush(job, fake)]);
  await recordPush(job, fake);
  expect(send).toHaveBeenCalledTimes(1);
  expect(fake.records.get(eventId)).toEqual({
    eventId,
    recipientId: trainerId,
    kind: "new_student",
  });
  expect(
    await withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } })),
  ).toMatchObject({ status: "recorded", recordedAt: now(), claimedAt: null });
  await recoverPushes(queue);
  expect(add).toHaveBeenCalledTimes(1);
});

it("skips an outdated assignment and notifies both active parties about reassignment", async () => {
  const { schoolId, trainerId, enrollmentId, eventId } = await fixture();
  const { next, oldId, newId } = await withSchool(schoolId, async (tx) => {
    const next = await tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        name: "New trainer",
        phoneE164: "+919999970003",
        passwordHash: randomUUID(),
      },
    });
    await tx.enrollment.update({ where: { id: enrollmentId }, data: { trainerId: next.id } });
    const { id: sourceId } = await tx.auditLog.create({
      data: {
        schoolId,
        entity: "enrollment",
        entityId: enrollmentId,
        action: "update",
        before: { trainerId },
        after: { trainerId: next.id },
      },
    });
    const old = await tx.pushEvent.create({
      data: { schoolId, sourceId, recipientId: trainerId, kind: "schedule_changed" },
    });
    const current = await tx.pushEvent.create({
      data: { schoolId, sourceId, recipientId: next.id, kind: "new_student" },
    });
    return { next: next.id, oldId: old.id, newId: current.id };
  });
  const fake = new FakePush();
  for (const id of [eventId, oldId, newId]) await recordPush({ schoolId, eventId: id }, fake);
  expect(fake.records.size).toBe(2);
  expect(fake.records.get(oldId)).toEqual({
    eventId: oldId,
    recipientId: trainerId,
    kind: "schedule_changed",
  });
  expect(fake.records.get(newId)).toEqual({
    eventId: newId,
    recipientId: next,
    kind: "new_student",
  });
  expect(
    await withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } })),
  ).toMatchObject({ status: "skipped", claimedAt: null });
});

it("retains exhausted failures without alert recursion and deduplicates the owner alert", async () => {
  const { schoolId, enrollmentId, eventId } = await fixture();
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
  const job = { schoolId, eventId };
  const read = () =>
    withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } }));
  const driver = {
    send: vi.fn(async () => {
      throw Error("failed");
    }),
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    await expect(recordPush(job, driver, attempt === 3)).rejects.toThrow("failed");
    expect((await read()).status).toBe(attempt === 3 ? "failed" : "pending");
  }
  await recordPush(job, driver);
  expect(driver.send).toHaveBeenCalledTimes(3);
  const add = vi.fn(async () => undefined);
  const queue = { add, getJob: async () => undefined };
  await recoverPushes(queue);
  expect(add).not.toHaveBeenCalled();
  const alert = () => alertOwner({ schoolId, enrollmentId }, "2027-01-04");
  await Promise.all([alert(), alert()]);
  const row = await withSchool(schoolId, (tx) =>
    tx.pushEvent.findFirstOrThrow({ where: { kind: "schedule_failed" } }),
  );
  expect(row.recipientId).toBe(owner.id);
  await expect(recordPush({ schoolId, eventId: row.id }, driver, true)).rejects.toThrow("failed");
  expect(await withSchool(schoolId, (tx) => tx.pushEvent.count())).toBe(2);
});

it("skips a pending event if the recipient was deactivated", async () => {
  const { schoolId, trainerId, eventId } = await fixture();
  await withSchool(schoolId, (tx) =>
    tx.user.update({ where: { id: trainerId }, data: { isActive: false } }),
  );
  const fake = new FakePush();
  await recordPush({ schoolId, eventId }, fake);
  expect(fake.records.size).toBe(0);
  expect(
    await withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } })),
  ).toMatchObject({ status: "skipped", claimedAt: null, recordedAt: null });
});

it.each(["pending", "processing"])(
  "reconciles a retained failure left %s after the last attempt",
  async (status) => {
    const { schoolId, eventId } = await fixture();
    if (status === "processing") {
      await withSchool(schoolId, (tx) =>
        tx.pushEvent.update({
          where: { id: eventId },
          data: { status, claimedAt: new Date(+now() - 120000) },
        }),
      );
    }
    const retained = { name: "push.send", data: { schoolId, eventId }, isFailed: async () => true };
    const queue = { add: vi.fn(async () => undefined), getJob: vi.fn(async () => retained) };
    await recoverPushes(queue);
    await recoverPushes(queue);
    expect(queue.getJob).toHaveBeenCalledExactlyOnceWith(eventId);
    expect(queue.add).not.toHaveBeenCalled();
    const row = await withSchool(schoolId, (tx) =>
      tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } }),
    );
    expect(row).toMatchObject({ status: "failed", claimedAt: null, recordedAt: null });
  },
);

it("leaves live retries and another school's failed job untouched", async () => {
  const { schoolId, eventId } = await fixture();
  const add = vi.fn(async () => undefined);
  const read = () =>
    withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } }));
  await recoverPushes({
    add,
    getJob: async () => ({
      name: "push.send",
      data: { schoolId, eventId },
      isFailed: async () => false,
    }),
  });
  expect((await read()).status).toBe("pending");
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await recoverPushes({
      add,
      getJob: async () => ({
        name: "push.send",
        data: { schoolId: randomUUID(), eventId },
        isFailed: async () => true,
      }),
    });
    expect((await read()).status).toBe("pending");
    expect(add).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledOnce();
  } finally {
    warning.mockRestore();
  }
});

it("does not overwrite a fresh lease acquired while checking a stale claim in Redis", async () => {
  const { schoolId, eventId } = await fixture();
  const claim = (claimedAt: Date) =>
    withSchool(schoolId, (tx) =>
      tx.pushEvent.update({
        where: { id: eventId },
        data: { status: "processing", claimedAt },
      }),
    );
  await claim(new Date(+now() - 120000));
  const add = vi.fn(async () => undefined);
  const job = {
    name: "push.send",
    data: { schoolId, eventId },
    isFailed: vi.fn(async () => {
      await claim(now());
      return true;
    }),
  };
  await recoverPushes({ add, getJob: async () => job });
  expect(job.isFailed).toHaveBeenCalledOnce();
  expect(add).not.toHaveBeenCalled();
  expect(
    await withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id: eventId } })),
  ).toMatchObject({ status: "processing", claimedAt: now() });
});
