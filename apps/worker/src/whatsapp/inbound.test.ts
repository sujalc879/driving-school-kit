import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Prisma, withSchool } from "@ds/db";
import { makeSignup, resetTestDb } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { fakeWebhook } from "@ds/integrations/whatsapp";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { recordPush } from "../push.js";
import { type ConnectedSchool, connectedSchool, nextPhone } from "./fixtures.js";
import { processCallback } from "./inbound.js";

const start = "2027-01-04T03:00:00.000Z";
const later = (seconds: number) => {
  const at = new Date(+new Date(start) + seconds * 1000);
  setTestNow(at.toISOString());
  return at;
};
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const say = (from: { phone?: string; userId?: string }, text: string, id?: string) => ({
  messages: [fakeWebhook.message(now(), from, text, id)],
});
const report = (status: string, fields: object) => ({
  statuses: [fakeWebhook.status(now(), { id: "wamid.out", status, ...fields })],
});
const changed = (previous: string, next: string) => ({
  messages: [
    {
      ...fakeWebhook.message(now(), {}, ""),
      type: "system",
      text: undefined,
      system: { type: "user_changed_user_id", user_id: next, previous_user_id: previous },
    },
  ],
});
const audits = (school: ConnectedSchool, entity: string, entityId: string) =>
  school.within((tx) => tx.auditLog.findMany({ where: { entity, entityId } }));
// The clock is fixed, so events can share a time. Look them up by what they are.
const callbacks = (school: ConnectedSchool, where: Prisma.WhatsappCallbackWhereInput = {}) =>
  school.within((tx) => tx.whatsappCallback.findMany({ where }));

it.each([["STOP"], [" unSub scRibe \n"], ["बंद"]])(
  "honors %s once and cancels only what has not been sent",
  async (text) => {
    const school = await connectedSchool();
    const ravi = await school.student();
    const other = await school.student();
    const waiting = await school.message(ravi);
    const sent = await school.message(ravi, {
      status: "sent",
      waMessageId: "wamid.1",
      dispatchStartedAt: now(),
    });
    const uncertain = await school.message(ravi, { dispatchStartedAt: now(), uncertainAt: now() });
    const history = await school.message(ravi, { relatedType: "m4_tick" });
    const unrelated = await school.message(other);

    const at = later(5);
    const id = randomUUID();
    await school.receive(say({ phone: ravi.phoneE164 }, text, id));
    expect(await school.person(ravi.id)).toMatchObject({ optedOutAt: at, whatsappOptIn: true });
    expect(await school.read(waiting.id)).toMatchObject({
      status: "skipped",
      skipReason: "opted_out",
    });
    for (const row of [sent, uncertain, history, unrelated])
      expect(await school.read(row.id)).toEqual(row);
    expect(await audits(school, "student", ravi.id)).toMatchObject([
      { action: "update", actorId: null, after: { optedOut: true } },
    ]);

    // A repeated or second STOP keeps the first time and adds no audit entry.
    later(60);
    await school.receive(say({ phone: ravi.phoneE164 }, text, id));
    await school.receive(say({ phone: ravi.phoneE164 }, "stop"));
    expect((await school.person(ravi.id)).optedOutAt).toEqual(at);
    expect(await audits(school, "student", ravi.id)).toHaveLength(1);
    const stored = await school.within((tx) => tx.message.findMany({ where: { direction: "in" } }));
    expect(stored).toHaveLength(2);
    for (const row of stored) expect(row).toMatchObject({ studentId: ravi.id, kind: "text" });
    // Applied payloads are erased and their keys stay for deduplication.
    for (const row of await callbacks(school))
      expect(row).toMatchObject({ status: "processed", payloadEnc: null });
  },
);

it("stores other replies without opting out and keeps strangers unassigned", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  for (const text of ["please stop", "stop it", "STOPPED", "ok 👍"])
    await school.receive(say({ phone: ravi.phoneE164 }, text));
  expect((await school.person(ravi.id)).optedOutAt).toBeNull();
  await school.receive(say({ phone: nextPhone() }, "STOP"));
  await school.receive({
    messages: [
      {
        ...fakeWebhook.message(now(), { phone: ravi.phoneE164 }, ""),
        type: "image",
        text: undefined,
      },
    ],
  });
  const stored = await school.within((tx) =>
    tx.message.findMany({ where: { direction: "in" }, select: { studentId: true, body: true } }),
  );
  expect(stored).toHaveLength(5);
  expect(stored.filter((m) => m.studentId === null)).toEqual([{ studentId: null, body: "STOP" }]);
});

it("applies an opt-out only at the school that received it", async () => {
  const first = await connectedSchool();
  const second = await connectedSchool();
  const phoneE164 = nextPhone();
  const here = await first.student({ phoneE164 });
  const there = await second.student({ phoneE164 });
  await first.receive(say({ phone: phoneE164 }, "STOP"));
  expect((await first.person(here.id)).optedOutAt).not.toBeNull();
  expect((await second.person(there.id)).optedOutAt).toBeNull();
  // An event ID from one school does nothing in another.
  const [callbackId = ""] = await first.store(say({ phone: phoneE164 }, "Hello"));
  await processCallback({ schoolId: second.schoolId, callbackId }, true);
  expect(await callbacks(first, { id: callbackId })).toMatchObject([{ status: "pending" }]);
});

it("learns a business-scoped ID and honors STOP from the ID alone", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  // The hidden number means nobody can be matched yet, so the STOP is kept unassigned.
  const stoppedAt = later(10);
  await school.receive(say({ userId: "IN.1" }, "STOP"));
  expect((await school.person(ravi.id)).optedOutAt).toBeNull();
  later(20);
  await school.receive(say({ phone: ravi.phoneE164, userId: "IN.1" }, "Hello"));
  expect(await school.person(ravi.id)).toMatchObject({
    waUserId: "IN.1",
    waWabaId: school.account.wabaId,
    optedOutAt: stoppedAt,
  });

  const asha = await school.student();
  await school.receive(say({ phone: asha.phoneE164, userId: "IN.2" }, "Hello"));
  await school.receive(say({ userId: "IN.2" }, "stop"));
  expect((await school.person(asha.id)).optedOutAt).toEqual(now());

  // Consent given after an unassigned STOP is newer and stands.
  await school.receive(say({ userId: "IN.3" }, "STOP"));
  later(30);
  const meera = await school.student();
  await school.receive(say({ phone: meera.phoneE164, userId: "IN.3" }, "Hello"));
  expect(await school.person(meera.id)).toMatchObject({ waUserId: "IN.3", optedOutAt: null });
});

it("honors a STOP sent under a new ID before Meta announced the change", async () => {
  const school = await connectedSchool();
  const ravi = await school.student({ waUserId: "IN.1", waWabaId: school.account.wabaId });
  const waiting = await school.message(ravi);
  const stoppedAt = later(10);
  await school.receive(say({ userId: "IN.7" }, "STOP"));
  expect((await school.person(ravi.id)).optedOutAt).toBeNull();
  later(20);
  await school.receive(changed("IN.1", "IN.7"));
  expect(await school.person(ravi.id)).toMatchObject({ waUserId: "IN.7", optedOutAt: stoppedAt });
  expect(await school.read(waiting.id)).toMatchObject({
    status: "skipped",
    skipReason: "opted_out",
  });
});

it("moves a changed ID, isolates conflicts and settles them after a correction", async () => {
  const school = await connectedSchool();
  const waWabaId = school.account.wabaId;
  const ravi = await school.student({ waUserId: "IN.1", waWabaId });
  const asha = await school.student({ waUserId: "IN.2", waWabaId });

  // Ravi's phone now reports another person's ID. Guessing could opt out the wrong student.
  await school.receive(say({ phone: ravi.phoneE164, userId: "IN.2" }, "STOP"));
  // An unknown ID on a phone with a different known ID is just as unclear.
  await school.receive(say({ phone: ravi.phoneE164, userId: "IN.9" }, "STOP"));
  // So is a known ID on the phone of a student who has none yet.
  const dev = await school.student();
  await school.receive(say({ phone: dev.phoneE164, userId: "IN.2" }, "STOP"));
  for (const { id } of [ravi, asha, dev]) expect((await school.person(id)).optedOutAt).toBeNull();
  expect((await school.person(dev.id)).waUserId).toBeNull();
  const kept = await callbacks(school);
  expect(kept).toMatchObject(
    Array(3).fill({ kind: "opt_out", status: "failed", errorCode: "identity_conflict" }),
  );
  for (const row of kept) expect(row.payloadEnc).toMatch(/^v1\./);
  expect(await school.within((tx) => tx.message.count({ where: { direction: "in" } }))).toBe(0);

  // Meta confirms the new ID. The second STOP is now clearly Ravi's. The others are still unclear.
  await school.receive(changed("IN.1", "IN.9"));
  expect(await school.person(ravi.id)).toMatchObject({ waUserId: "IN.9", optedOutAt: now() });
  expect((await school.person(asha.id)).optedOutAt).toBeNull();
  expect((await callbacks(school)).map((row) => row.status).sort()).toEqual([
    "failed",
    "failed",
    "processed",
    "processed",
  ]);

  // An ID that belongs to another current student is never taken over.
  await school.receive(changed("IN.9", "IN.2"));
  expect((await school.person(ravi.id)).waUserId).toBe("IN.9");
  await school.receive(changed("IN.404", "IN.405"));

  // An archived record gives way to the same person's new enrollment.
  await school.within((tx) =>
    tx.student.update({ where: { id: asha.id }, data: { archivedAt: now() } }),
  );
  const again = await school.student();
  await school.receive(say({ phone: again.phoneE164, userId: "IN.2" }, "Hello"));
  expect((await school.person(again.id)).waUserId).toBe("IN.2");
});

it("moves delivery forward from repeated and out-of-order reports", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const sending = { claimId: randomUUID(), claimedAt: now(), dispatchStartedAt: now() };
  const message = await school.message(ravi, sending);
  const correlation = { biz_opaque_callback_data: message.id, recipient_user_id: "IN.1" };

  // The report beats the worker that is still waiting for Meta's answer.
  await school.receive(
    report("delivered", { ...correlation, recipient_id: ravi.phoneE164.slice(1) }),
  );
  expect(await school.read(message.id)).toMatchObject({
    status: "delivered",
    waMessageId: "wamid.out",
    claimId: null,
    claimedAt: null,
  });
  expect((await school.person(ravi.id)).waUserId).toBe("IN.1");
  for (const status of ["sent", "failed", "delivered"]) await school.receive(report(status, {}));
  expect((await school.read(message.id)).status).toBe("delivered");
  await school.receive(report("read", {}));
  await school.receive(report("failed", { errors: [{ code: 131026 }] }));
  expect(await school.read(message.id)).toMatchObject({ status: "read", errorCode: null });

  // Meta's ID and ours must describe the same message.
  await school.receive({
    statuses: [fakeWebhook.status(now(), { id: "wamid.other", status: "failed", ...correlation })],
  });
  expect((await school.read(message.id)).status).toBe("read");
  expect(await callbacks(school, { status: "failed" })).toMatchObject([
    { eventKey: "status:wamid.other:failed", errorCode: "provider_id_mismatch" },
  ]);
  expect(await school.within((tx) => tx.pushEvent.count())).toBe(0);
});

it("reports a failure once and lets later proof of delivery replace it", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const first = await school.message(ravi, {
    status: "sent",
    waMessageId: "wamid.out",
    dispatchStartedAt: now(),
  });
  const failure = report("failed", { errors: [{ code: 131026 }] });
  await school.receive(failure);
  await school.receive(failure);
  expect(await school.read(first.id)).toMatchObject({ status: "failed", errorCode: "meta_131026" });
  const [alert, ...others] = await school.within((tx) =>
    tx.pushEvent.findMany({ include: { source: true } }),
  );
  expect(others).toEqual([]);
  expect(alert).toMatchObject({
    recipientId: school.ownerId,
    kind: "message_failed",
    source: { entity: "message", entityId: first.id, actorId: null },
  });
  const push = new FakePush();
  await recordPush({ schoolId: school.schoolId, eventId: alert?.id ?? "" }, push);
  expect([...push.records.values()]).toEqual([
    { eventId: alert?.id, recipientId: school.ownerId, kind: "message_failed" },
  ]);

  // The owner asked for a resend, then Meta reports that the first one arrived after all.
  const resend = await school.message(ravi, {
    attemptNo: 2,
    retryOfId: first.id,
    clientRequestId: randomUUID(),
  });
  await school.receive(report("read", {}));
  expect(await school.read(first.id)).toMatchObject({ status: "read", errorCode: null });
  expect(await school.read(resend.id)).toMatchObject({
    status: "skipped",
    skipReason: "already_delivered",
  });
});

it("retries a report that has no message yet and never crosses senders", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const [callbackId = ""] = await school.store(report("delivered", {}));
  const job = { schoolId: school.schoolId, callbackId };
  await expect(processCallback(job)).rejects.toThrow("WhatsApp event failed");
  expect(await callbacks(school)).toMatchObject([{ status: "pending" }]);
  const message = await school.message(ravi, { status: "sent", waMessageId: "wamid.out" });
  await processCallback(job);
  expect((await school.read(message.id)).status).toBe("delivered");

  // A message sent from an earlier number is out of reach for this one.
  const older = await withSchool(school.schoolId, (tx) => makeSignup(tx, school.schoolId, now()));
  const previous = await school.message(ravi, {
    status: "sent",
    waMessageId: "wamid.previous",
    generationId: older.id,
  });
  const fields = { id: "wamid.previous", biz_opaque_callback_data: previous.id };
  await expect(school.receive(report("read", fields))).rejects.toThrow("WhatsApp event failed");
  expect((await school.read(previous.id)).status).toBe("sent");
  const [unmatched] = await callbacks(school, { eventKey: "status:wamid.previous:read" });
  expect(unmatched).toMatchObject({ status: "failed", errorCode: "unmatched_message" });
  expect(unmatched?.payloadEnc).toMatch(/^v1\./);
});
