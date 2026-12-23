import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { expect, it } from "vitest";
import { trainerPhone } from "../owner/fixtures.js";
import { classroom } from "../trainer/fixtures.js";

const a = classroom(),
  b = classroom();
const { schoolId } = a;
function action(row: { id: string; startsAt: Date } | undefined) {
  if (!row) throw Error("Missing class");
  const source = { clientRequestId: randomUUID(), expectedStartsAt: row.startsAt.toISOString() };
  const path = `sessions/${row.id}`;
  return {
    source,
    absent: `${path}/absent`,
    save: `${path}/reschedule`,
    slots: `${path}/free-slots?mode=move&date=2027-01-05`,
    move: { ...source, action: "move", contacted: true, date: "2027-01-05", slotStart: "17:00" },
  };
}
it("marks absence once, refills and never sends an absence message", async () => {
  const r = await a.enroll(3);
  const first = action(r.sessions[0]),
    second = action(r.sessions[1]);
  expect((await r.request("POST", second.absent, second.source)).statusCode).toBe(400);
  const mark = () => r.request("POST", first.absent, first.source);
  const [one, two] = await Promise.all([mark(), mark()]);
  expect(one.statusCode).toBe(200);
  expect(two.json()).toEqual(one.json());
  expect((await r.request("POST", first.save, first.move)).json().error.code).toBe(
    "REQUEST_CONFLICT",
  );
  expect(
    (await r.request("POST", first.save, { ...first.move, clientRequestId: randomUUID() })).json()
      .error.code,
  ).toBe("SESSION_CHANGED");
  expect((await r.request("GET", "today")).json().items).toMatchObject([
    { done: 0, status: "absent" },
  ]);
  const list = (await r.request("GET", r.path)).json();
  expect(list.sessions).toHaveLength(4);
  expect(list.lessons.every((l: { completedAt: string | null }) => !l.completedAt)).toBe(true);
  await withSchool(schoolId, async (tx) => {
    expect(
      await tx.message.findMany({
        where: { studentId: r.studentId },
        select: { templateName: true },
      }),
    ).toEqual([{ templateName: "admission_welcome" }]);
    expect(
      await tx.pushEvent.count({ where: { recipientId: r.trainerId, kind: "schedule_changed" } }),
    ).toBe(0);
    expect(
      await tx.auditLog.count({
        where: { entity: "class_action", entityId: first.source.clientRequestId },
      }),
    ).toBe(1);
  });
});
it("changes only eligible intervals and rejects stale saves", async () => {
  const r = await a.enroll(25);
  const second = action(r.sessions[1]),
    third = action(r.sessions[2]),
    fourth = action(r.sessions[3]);
  const slots = (await r.request("GET", second.slots)).json();
  expect(slots.slotStarts).toContain("17:00");
  expect(
    (await r.request("POST", second.save, { ...second.move, contacted: false })).statusCode,
  ).toBe(400);
  const save = () => r.request("POST", second.save, second.move);
  expect((await save()).statusCode).toBe(200);
  expect((await save()).statusCode).toBe(200);
  expect(
    (await a.call("POST", second.save, { ...second.move, clientRequestId: randomUUID() })).json()
      .error.code,
  ).toBe("SESSION_CHANGED");
  const cancel = {
    ...third.source,
    action: "cancel",
    contacted: true,
    cause: "trainer_unavailable",
    reason: "Trainer away",
  };
  expect((await r.request("POST", third.save, { ...cancel, reason: " " })).statusCode).toBe(400);
  expect((await r.request("POST", third.save, cancel)).statusCode).toBe(200);
  const daily = {
    ...fourth.source,
    action: "daily",
    contacted: true,
    effectiveOn: "2027-01-08",
    expectedSlot: "07:00",
    slotStart: "08:00",
  };
  expect((await r.request("POST", fourth.save, daily)).statusCode).toBe(200);
  const regenerate = `enrollments/${r.enrollmentId}/regenerate`;
  for (let i = 0; i < 2; i++)
    expect((await a.call("POST", regenerate, {})).json()).toEqual({
      scheduled: 0,
      needsAttention: 0,
    });
  const week = (
    await a.call("GET", `schedule?view=week&date=2027-01-05&trainerId=${r.trainerId}`)
  ).json();
  expect(week.items.map((s: { startsAt: string }) => s.startsAt)).toEqual([
    "2027-01-04T01:30:00.000Z",
    "2027-01-05T11:30:00.000Z",
    "2027-01-07T01:30:00.000Z",
    "2027-01-08T02:30:00.000Z",
    "2027-01-09T02:30:00.000Z",
  ]);
  await withSchool(schoolId, async (tx) => {
    expect(await tx.classSession.findUnique({ where: { id: r.sessions[1]?.id } })).toMatchObject({
      movedFrom: r.sessions[1]?.startsAt,
      changedBy: r.trainerId,
      generatedFor: new Date("2027-01-05"),
    });
    expect(await tx.classSession.findUnique({ where: { id: r.sessions[2]?.id } })).toMatchObject({
      reason: "Trainer away",
      cancelCause: "trainer_unavailable",
      status: "cancelled",
    });
    expect(
      await tx.message.findMany({
        where: { studentId: r.studentId },
        select: { templateName: true },
      }),
    ).toEqual([{ templateName: "admission_welcome" }]);
  });
  const move = {
    ...fourth.move,
    clientRequestId: randomUUID(),
    date: "2027-01-07",
    slotStart: "11:00",
  };
  for (let i = 0; i < 2; i++)
    expect((await a.call("POST", fourth.save, move)).statusCode).toBe(200);
  expect(
    await withSchool(schoolId, (tx) =>
      tx.pushEvent.count({ where: { recipientId: r.trainerId, kind: "schedule_changed" } }),
    ),
  ).toBe(1);
});
it("lets only the owner move and cancel unresolved clashes", async () => {
  for (const cancel of [false, true]) {
    const r = await a.enroll(1);
    const first = action(r.sessions[0]);
    await withSchool(schoolId, (tx) =>
      tx.classSession.update({
        where: { id: r.sessions[0]?.id },
        data: { status: "needs_attention" },
      }),
    );
    expect((await r.request("GET", first.slots)).statusCode).toBe(404);
    expect((await r.request("POST", first.save, first.move)).statusCode).toBe(404);
    expect((await a.call("GET", first.slots)).statusCode).toBe(200);
    const body = cancel
      ? {
          ...first.source,
          action: "cancel",
          cause: "manual",
          contacted: true,
          reason: "Not required",
        }
      : first.move;
    expect((await a.call("POST", first.save, body)).statusCode).toBe(200);
    expect((await a.call("GET", "schedule/needs-attention")).json().items).toEqual([]);
  }
});
it("isolates M4 data and actions, including after reassignment", async () => {
  const r = await a.enroll(),
    other = await a.enroll(),
    foreign = await b.enroll();
  const first = action(r.sessions[0]);
  const tick = (await r.request("POST", "ticks", r.tick(0))).json();
  const undo = `ticks/${tick.tickId}`;
  const next = action(r.sessions[1]);
  const operations = [
    ["GET", next.slots, undefined],
    ["POST", next.save, next.move],
    ["POST", first.absent, first.source],
    ["POST", "ticks", r.tick(1, true)],
    ["DELETE", undo, undefined],
  ] as const;
  for (const [method, path, body] of operations) {
    for (const x of [other, foreign])
      expect((await x.request(method, path, body)).statusCode, path).toBe(404);
    if (path !== first.absent) {
      expect((await b.call(method, path, body)).statusCode, path).toBe(404);
      expect((await a.call(method, path, body, r.token)).statusCode, path).toBe(403);
    }
    expect((await r.request(method, path, body, "")).statusCode, path).toBe(401);
    expect((await r.request(method, path, body, r.token, "old")).statusCode, path).toBe(426);
    expect(
      (
        await r.request(
          method,
          `${path}${path.includes("?") ? "&" : "?"}schoolId=${schoolId}`,
          body,
        )
      ).statusCode,
      path,
    ).toBe(400);
    if (method !== "GET")
      expect((await r.request(method, path, { ...body, schoolId })).statusCode, path).toBe(400);
  }
  for (const planStatus of ["expired", "suspended", "active"] as const) {
    await withSchool(schoolId, (tx) =>
      tx.school.update({ where: { id: schoolId }, data: { planStatus } }),
    );
    if (planStatus === "active") break;
    expect((await r.request("GET", "today")).json().readOnly).toBe(true);
    for (const [method, path, body] of operations)
      if (method !== "GET")
        expect((await r.request(method, path, body)).json().error.code).toBe("SCHOOL_READ_ONLY");
  }
  expect((await r.request("POST", next.save, next.move)).statusCode).toBe(200);
  const phoneE164 = await trainerPhone();
  const target = await withSchool(schoolId, (tx) =>
    tx.user.create({
      data: {
        schoolId,
        name: "Spare",
        role: "trainer",
        phoneE164,
        passwordHash: randomUUID(),
      },
    }),
  );
  expect(
    (await a.call("PATCH", `enrollments/${r.enrollmentId}/trainer`, { trainerId: target.id }))
      .statusCode,
  ).toBe(200);
  for (const [method, path, body] of operations)
    expect((await r.request(method, path, body)).statusCode, path).toBe(404);
  expect((await r.request("GET", r.path)).statusCode).toBe(404);
});
it("rejects a competing daily edit even if the selected class predates its effective date", async () => {
  const r = await a.enroll();
  const first = action(r.sessions[0]);
  const slots = await r.request("GET", first.slots.replace("move", "daily"));
  expect(slots.json().effectiveSlot).toBe("07:00");
  const input = {
    ...first.source,
    action: "daily",
    contacted: true,
    expectedSlot: slots.json().effectiveSlot,
    effectiveOn: "2027-01-05",
    slotStart: "08:00",
  };
  expect((await r.request("POST", first.save, input)).statusCode).toBe(200);
  expect((await r.request("POST", first.save, input)).statusCode).toBe(200);
  const competing = { ...input, clientRequestId: randomUUID(), slotStart: "09:00" };
  expect((await a.call("POST", first.save, competing)).json().error.code).toBe("SESSION_CHANGED");
  for (const send of [a.call, r.request]) {
    const blind = { ...competing, expectedSlot: undefined };
    expect((await send("POST", first.save, blind)).statusCode).toBe(400);
  }
  expect((await r.request("GET", first.slots.replace("move", "daily"))).json().effectiveSlot).toBe(
    "08:00",
  );
});
