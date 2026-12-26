import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { admittedSchema, trainerSchema } from "@ds/shared/contract";
import { expect, it, vi } from "vitest";
import { afterCommit, collectJobs, enqueuePush, type Publish } from "../../plugins/after-commit.js";
import { classroom } from "../trainer/fixtures.js";
import { trainerPhone } from "./fixtures.js";

const owner = classroom();
const foreign = classroom();

it("records one event per assignment or affected trainer, including calendar changes", async () => {
  const first = await owner.enroll(25);
  const second = await owner.enroll(25);
  const events = () =>
    withSchool(owner.schoolId, (tx) =>
      tx.pushEvent.findMany({
        select: { kind: true, recipientId: true, source: { select: { entity: true } } },
      }),
    );

  expect((await owner.call("POST", "admissions", first.admission)).statusCode).toBe(200);
  expect(await events()).toHaveLength(2);
  const sameTrainer = {
    ...first.admission,
    clientRequestId: randomUUID(),
    student: { ...first.admission.student, phone: "9999980100", name: "Asha" },
    slotStart: "08:00",
  };
  const extra = admittedSchema.parse((await owner.call("POST", "admissions", sameTrainer)).json());
  expect((await events()).filter((e) => e.kind === "new_student")).toHaveLength(3);

  const holiday = await owner.call("POST", "holidays", { date: "2027-01-05", reason: "Closed" });
  expect(holiday.statusCode).toBe(201);
  const path = `holidays/${holiday.json().id}`;
  expect((await owner.call("PATCH", path, { reason: "Still closed" })).statusCode).toBe(200);
  const changes = (await events()).filter((e) => e.kind === "schedule_changed");
  expect(changes.map((e) => e.recipientId).sort()).toEqual(
    [first.trainerId, second.trainerId].sort(),
  );
  expect((await owner.call("DELETE", path)).statusCode).toBe(204);
  expect((await events()).filter((e) => e.source.entity === "school_holiday")).toHaveLength(4);
  for (let i = 0; i < 2; i++)
    expect((await owner.call("PATCH", "settings", { workingDays: [1, 3, 5] })).statusCode).toBe(
      200,
    );
  expect((await events()).filter((e) => e.source.entity === "school")).toHaveLength(2);

  const assign = (id: string) =>
    owner.call("PATCH", `enrollments/${id}/trainer`, { trainerId: second.trainerId });
  expect((await assign(first.enrollmentId)).statusCode).toBe(409);
  expect((await assign(extra.enrollmentId)).statusCode).toBe(200);
  expect((await assign(extra.enrollmentId)).statusCode).toBe(200);
  const assignments = (await events()).filter((e) => e.source.entity === "enrollment");
  expect(assignments).toHaveLength(5);
  expect(assignments.filter((e) => e.kind === "schedule_changed")).toMatchObject([
    { recipientId: first.trainerId },
  ]);
  expect(
    assignments.filter((e) => e.kind === "new_student" && e.recipientId === second.trainerId),
  ).toHaveLength(2);
  expect(
    await withSchool(owner.schoolId, (tx) =>
      tx.message.findMany({ select: { templateName: true } }),
    ),
  ).toEqual(Array(3).fill({ templateName: "admission_welcome" }));
  expect(await withSchool(foreign.schoolId, (tx) => tx.pushEvent.count())).toBe(0);
});

it("publishes IDs only after commit, leaves failures pending and discards rolled back work", async () => {
  const { schoolId } = foreign;
  const { trainerId, enrollmentId, at } = await foreign.enroll();
  let visible: string | undefined;
  const publish = vi.fn<Publish>(async (job) => {
    if (!("eventId" in job)) throw Error();
    visible = await withSchool(
      job.schoolId,
      async (tx) => (await tx.pushEvent.findUniqueOrThrow({ where: { id: job.eventId } })).status,
    );
    throw Error("queue unavailable");
  });
  const work = (rollback: boolean) =>
    withSchool(schoolId, (tx) =>
      collectJobs(tx, async (tx) => {
        const { id } = await tx.auditLog.create({
          data: {
            schoolId,
            at,
            entity: "enrollment",
            entityId: enrollmentId,
            action: "regenerate",
          },
        });
        await enqueuePush(tx, id, [trainerId, trainerId], "schedule_changed");
        await enqueuePush(tx, id, trainerId, "schedule_changed");
        if (rollback) throw Error("rollback");
        return id;
      }),
    );
  const log = foreign.app.monitor;
  await expect(afterCommit(() => work(true), publish, log)).rejects.toThrow("rollback");
  expect(publish).not.toHaveBeenCalled();
  const warning = vi.spyOn(log, "warn");
  try {
    const sourceId = await afterCommit(() => work(false), publish, log);
    const rows = await withSchool(schoolId, (tx) =>
      tx.pushEvent.findMany({ where: { kind: "schedule_changed" } }),
    );
    expect(rows).toMatchObject([{ sourceId, recipientId: trainerId, status: "pending" }]);
    expect(visible).toBe("pending");
    expect(publish.mock.calls).toEqual([[{ schoolId, eventId: rows[0]?.id }]]);
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      "job_deferred",
      { queue: "push", job: "push.send", schoolId },
      Error("queue unavailable"),
    );
  } finally {
    warning.mockRestore();
  }
});

it("retires elapsed clashes under the original trainer on reassignment", async () => {
  const { schoolId } = owner;
  const { trainerId, enrollmentId, at } = await owner.enroll();
  const replacement = await owner.call("POST", "trainers", {
    name: "Replacement",
    phone: await trainerPhone(),
    temporaryPassword: randomUUID(),
  });
  const next = trainerSchema.parse(replacement.json());
  const marker = await withSchool(schoolId, async (tx) => {
    const row = await tx.classSession.create({
      data: {
        schoolId,
        trainerId,
        enrollmentId,
        status: "needs_attention",
        startsAt: new Date(+at - 3600000),
        endsAt: new Date(+at - 1800000),
      },
    });
    await tx.auditLog.create({
      data: { schoolId, entity: "class_session", entityId: row.id, action: "create", at },
    });
    return row.id;
  });
  expect(
    (await owner.call("PATCH", `enrollments/${enrollmentId}/trainer`, { trainerId: next.id }))
      .statusCode,
  ).toBe(200);
  await withSchool(schoolId, async (tx) => {
    const row = await tx.classSession.findUniqueOrThrow({ where: { id: marker } });
    expect(row).toMatchObject({
      trainerId,
      status: "cancelled",
      cancelCause: "manual",
      reason: "Unresolved clash before reassignment",
    });
    expect(
      await tx.auditLog.findFirstOrThrow({
        where: { entity: "class_session", entityId: marker, action: "update" },
      }),
    ).toMatchObject({
      actorId: row.changedBy,
      before: { status: "needs_attention" },
      after: { status: "cancelled" },
    });
    expect(
      await tx.classSession.count({
        where: { enrollmentId, trainerId: next.id, status: "scheduled" },
      }),
    ).toBe(3);
  });
});
