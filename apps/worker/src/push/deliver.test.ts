import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Prisma, withSchool } from "@ds/db";
import { makePhone, resetTestDb } from "@ds/db/test";
import { FakePush, PushError, type PushMessage } from "@ds/integrations/push";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { log } from "../log.js";
import { plainSchool } from "../whatsapp/fixtures.js";
import { deliverPush, PushRefused } from "./deliver.js";
import { addEvent, readEvent } from "./fixtures.js";
import { checkPushReceipts } from "./receipts.js";
import { recoverPushes } from "./recover.js";

const start = "2027-01-04T03:00:00.000Z";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => {
  setTestNow(null);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

/** A calendar change needs no student, so these tests can look at delivery alone. */
async function setup(...tokens: string[]) {
  const school = await plainSchool();
  const { schoolId, trainerId: userId } = school;
  const holiday = { entity: "school_holiday", entityId: randomUUID(), action: "create" };
  const change = () => addEvent(schoolId, userId, "schedule_changed", holiday);
  const eventId = await change();
  await withSchool(schoolId, async (tx) => {
    for (const token of tokens) await makePhone(tx, { schoolId, userId }, now(), token);
  });
  const phones = () =>
    withSchool(schoolId, async (tx) =>
      (await tx.deviceToken.findMany({ orderBy: { expoPushToken: "asc" } })).map(
        (d) => d.expoPushToken,
      ),
    );
  const update = (data: Prisma.DeviceTokenUncheckedUpdateManyInput) =>
    withSchool(schoolId, (tx) => tx.deviceToken.updateMany({ data }));
  return {
    ...school,
    change,
    eventId,
    phones,
    update,
    job: { schoolId, eventId },
    read: () => readEvent(schoolId, eventId),
  };
}
const reached = (message: PushMessage | undefined) => message?.devices.map((d) => d.token).sort();

it("sends each event once per valid phone, outside the transaction", async () => {
  const { schoolId, trainerId, ownerId, job, read, eventId } = await setup("phone-a", "phone-b");
  await withSchool(schoolId, async (tx) => {
    const trainer = { schoolId, userId: trainerId };
    await makePhone(tx, { schoolId, userId: ownerId }, now(), "owner-phone");
    const signedOut = await makePhone(tx, trainer, now(), "signed-out");
    await tx.authSession.update({
      where: { id: signedOut.sessionId ?? "" },
      data: { revokedAt: now() },
    });
    // This sign-in ended a moment ago.
    await makePhone(tx, trainer, new Date(+now() - 30 * 86_400_000), "expired");
    // Tokens from before M2 have no session and can't be trusted.
    await tx.deviceToken.create({
      data: { ...trainer, platform: "android", appVersion: "0.1.0", expoPushToken: "no-session" },
    });
  });
  const driver = new FakePush();
  const original = driver.send.bind(driver);
  const send = vi.spyOn(driver, "send").mockImplementation(async (message) => {
    // Another connection already sees the claim, so no transaction is open here.
    expect(await read()).toMatchObject({ status: "processing", claimedAt: now() });
    return original(message);
  });
  await deliverPush({ schoolId: randomUUID(), eventId }, driver, false);
  expect(send).not.toHaveBeenCalled();
  await Promise.all([deliverPush(job, driver, false), deliverPush(job, driver, false)]);
  await deliverPush(job, driver, false);
  expect(send).toHaveBeenCalledOnce();
  expect(reached(driver.records.get(eventId))).toEqual(["phone-a", "phone-b"]);
  const saved = await read();
  expect(saved).toMatchObject({
    status: "recorded",
    recordedAt: now(),
    claimedAt: null,
    reason: null,
    tickets: [{ ticket: expect.any(String) }, { ticket: expect.any(String) }],
  });
  // The row keeps our own IDs and Expo's ticket numbers, never a token.
  expect(JSON.stringify(saved)).not.toMatch(/phone-[ab]/);
});

it("skips a person without a phone and reaches one who signs in later", async () => {
  const { job, read, schoolId, trainerId, change } = await setup();
  const driver = new FakePush();
  await deliverPush(job, driver, false);
  expect(driver.records.size).toBe(0);
  expect(await read()).toMatchObject({ status: "skipped", reason: "no_device" });
  await withSchool(schoolId, (tx) =>
    makePhone(tx, { schoolId, userId: trainerId }, now(), "new-phone"),
  );
  const next = await change();
  await deliverPush({ schoolId, eventId: next }, driver, false);
  expect([...driver.records.keys()]).toEqual([next]);
});

it("forgets a dead phone and keeps the others", async () => {
  const { job, read, phones, change, schoolId } = await setup("alive", "dead");
  const other = await plainSchool();
  await withSchool(other.schoolId, (tx) =>
    makePhone(tx, { schoolId: other.schoolId, userId: other.ownerId }, now(), "other-school"),
  );
  const driver = new FakePush();
  driver.refuse.set("dead", "DeviceNotRegistered");
  await deliverPush(job, driver, false);
  expect(await read()).toMatchObject({ status: "recorded", tickets: [{}] });
  expect(await phones()).toEqual(["alive"]);
  driver.refuse.set("alive", "DeviceNotRegistered");
  const eventId = await change();
  await deliverPush({ schoolId, eventId }, driver, false);
  expect(await readEvent(schoolId, eventId)).toMatchObject({
    status: "skipped",
    reason: "no_device",
  });
  expect(await phones()).toEqual([]);
  expect(await withSchool(other.schoolId, (tx) => tx.deviceToken.count())).toBe(1);
});

it("tries an outage three times and a refusal once", async () => {
  const { job, read, phones, change, schoolId } = await setup("phone-a");
  const outage = new PushError("expo_unreachable", true);
  const driver = new FakePush();
  const send = vi.spyOn(driver, "send").mockRejectedValue(outage);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const failure = await deliverPush(job, driver, attempt === 3).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(PushRefused);
    expect(await read()).toMatchObject(
      attempt === 3
        ? { status: "failed", reason: "expo_unreachable", claimedAt: null }
        : { status: "pending", reason: null, claimedAt: null },
    );
  }
  await deliverPush(job, driver, false);
  expect(send).toHaveBeenCalledTimes(3);
  // A failed push never causes another alert.
  expect(await withSchool(schoolId, (tx) => tx.pushEvent.count())).toBe(1);

  const refused = async (reason: string) => {
    const eventId = await change();
    await expect(deliverPush({ schoolId, eventId }, driver, false)).rejects.toBeInstanceOf(
      PushRefused,
    );
    expect(await readEvent(schoolId, eventId)).toMatchObject({ status: "failed", reason });
  };
  send.mockRejectedValue(new PushError("UNAUTHORIZED", false));
  await refused("UNAUTHORIZED");
  send.mockRestore();
  driver.refuse.set("phone-a", "InvalidCredentials");
  await refused("InvalidCredentials");
  expect(await phones()).toEqual(["phone-a"]);
  // Anything unexpected is tried again and leaves no detail behind.
  vi.spyOn(driver, "send").mockRejectedValue(new Error("phone-a exploded"));
  const eventId = await change();
  await expect(deliverPush({ schoolId, eventId }, driver, true)).rejects.toThrow(
    "Push was not accepted",
  );
  expect(await readEvent(schoolId, eventId)).toMatchObject({ reason: "push_failed" });
});

it("sends again when a worker stopped, and ignores its late answer", async () => {
  const { job, read } = await setup("phone-a");
  let answer: () => void = () => {};
  const slow = new FakePush();
  vi.spyOn(slow, "send").mockImplementation(async ({ devices }) => {
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    return devices.map(({ id }) => ({ deviceId: id, error: "InvalidCredentials" }));
  });
  const first = deliverPush(job, slow, true).catch((error: unknown) => error);
  await expect.poll(async () => (await read()).status).toBe("processing");
  const second = new FakePush();
  setTestNow("2027-01-04T03:01:59.999Z");
  await deliverPush(job, second, false);
  expect(second.records.size).toBe(0);
  setTestNow("2027-01-04T03:02:00.000Z");
  await deliverPush(job, second, false);
  expect(second.records.size).toBe(1);
  answer();
  // The stopped worker reports its own result, but the event is no longer its to change.
  expect(await first).toBeInstanceOf(PushRefused);
  expect(await read()).toMatchObject({ status: "recorded", reason: null });
});

it("reads each receipt once, after 15 minutes", async () => {
  const { job, read, phones } = await setup("alive", "gone");
  const driver = new FakePush();
  driver.refuseLater.set("gone", "DeviceNotRegistered");
  await deliverPush(job, driver, false);
  const receipts = vi.spyOn(driver, "receipts");
  setTestNow("2027-01-04T03:14:59.999Z");
  await checkPushReceipts(driver);
  expect(receipts).not.toHaveBeenCalled();
  setTestNow("2027-01-04T03:15:00.000Z");
  await checkPushReceipts(driver);
  await checkPushReceipts(driver);
  expect(receipts).toHaveBeenCalledOnce();
  expect(await read()).toMatchObject({ status: "recorded", tickets: null, reason: null });
  expect(await phones()).toEqual(["alive"]);
});

it("keeps a phone that registered again after the push", async () => {
  const { job, phones, update } = await setup("phone-a");
  const driver = new FakePush();
  driver.refuseLater.set("phone-a", "DeviceNotRegistered");
  await deliverPush(job, driver, false);
  setTestNow("2027-01-04T03:20:00.000Z");
  await update({ lastSeenAt: now() });
  await checkPushReceipts(driver);
  expect(await phones()).toEqual(["phone-a"]);
});

it("fails an event only when every phone was refused", async () => {
  const errors = vi.spyOn(log, "error");
  const one = await setup("phone-a");
  const two = await setup("phone-b", "phone-c");
  const driver = new FakePush();
  for (const token of ["phone-a", "phone-b"]) driver.refuseLater.set(token, "MismatchSenderId");
  for (const { job } of [one, two]) await deliverPush(job, driver, false);
  setTestNow("2027-01-04T03:15:00.000Z");
  await checkPushReceipts(driver);
  expect(await one.read()).toMatchObject({
    status: "failed",
    reason: "MismatchSenderId",
    tickets: null,
  });
  expect(await two.read()).toMatchObject({ status: "recorded", tickets: null });
  expect(await one.phones()).toEqual(["phone-a"]);
  const refused = ({ schoolId, eventId: recordId }: typeof one) => [
    "push_refused",
    { schoolId, recordId, code: "MismatchSenderId" },
  ];
  expect(errors.mock.calls).toHaveLength(2);
  expect(errors.mock.calls).toEqual(expect.arrayContaining([refused(one), refused(two)]));
});

it("waits a day for a missing receipt, and one school's trouble doesn't stop another", async () => {
  const one = await setup("phone-a", "phone-b");
  const two = await setup("phone-c");
  const driver = new FakePush();
  for (const { job } of [one, two]) await deliverPush(job, driver, false);
  const tickets = (await one.read()).tickets as { deviceId: string; ticket: string }[];
  const [open] = tickets;
  if (!open) throw Error("Missing ticket");
  driver.unanswered.add(open.ticket);
  setTestNow("2027-01-04T03:15:00.000Z");
  const original = driver.receipts.bind(driver);
  const receipts = vi.spyOn(driver, "receipts").mockImplementation(async (asked) => {
    if (!asked.includes(open.ticket)) throw new PushError("expo_unreachable", true);
    return original(asked);
  });
  await expect(checkPushReceipts(driver)).rejects.toThrow("Push receipts are incomplete");
  expect((await one.read()).tickets).toEqual([open]);
  expect((await two.read()).tickets).toHaveLength(1);
  receipts.mockRestore();
  await checkPushReceipts(driver);
  expect((await two.read()).tickets).toBeNull();
  setTestNow("2027-01-05T02:59:59.999Z");
  await checkPushReceipts(driver);
  expect((await one.read()).tickets).toEqual([open]);
  setTestNow(new Date(Date.parse(start) + 86_400_000).toISOString());
  await checkPushReceipts(driver);
  expect(await one.read()).toMatchObject({ status: "recorded", tickets: null });
});

const retry = { attempts: 3, backoff: { type: "exponential", delay: 30000 }, removeOnFail: false };

it("adds a job for every waiting event, including alerts from other workers", async () => {
  const { job, eventId, schoolId, read } = await setup("phone-a");
  const add = vi.fn(async () => undefined);
  const queue = { add, getJob: async () => undefined };
  await recoverPushes(queue);
  expect(add.mock.calls).toEqual([
    ["push.send", job, expect.objectContaining({ ...retry, jobId: eventId })],
  ]);
  add.mockClear();
  const claim = (claimedAt: Date) =>
    withSchool(schoolId, (tx) =>
      tx.pushEvent.update({ where: { id: eventId }, data: { status: "processing", claimedAt } }),
    );
  await claim(now());
  await recoverPushes(queue);
  expect(add).not.toHaveBeenCalled();
  setTestNow("2027-01-04T03:02:00.000Z");
  await recoverPushes(queue);
  expect(add).toHaveBeenCalledOnce();
  await deliverPush(job, new FakePush(), false);
  await recoverPushes(queue);
  expect(add).toHaveBeenCalledOnce();
  expect((await read()).status).toBe("recorded");
});

it.each(["pending", "processing"])(
  "closes an event left %s by a job that gave up",
  async (status) => {
    const { schoolId, eventId, job, read } = await setup();
    if (status === "processing")
      await withSchool(schoolId, (tx) =>
        tx.pushEvent.update({
          where: { id: eventId },
          data: { status, claimedAt: new Date(+now() - 120_000) },
        }),
      );
    const retained = { name: "push.send", data: job, isFailed: async () => true };
    const queue = { add: vi.fn(async () => undefined), getJob: vi.fn(async () => retained) };
    await recoverPushes(queue);
    await recoverPushes(queue);
    expect(queue.getJob).toHaveBeenCalledExactlyOnceWith(eventId);
    expect(queue.add).not.toHaveBeenCalled();
    expect(await read()).toMatchObject({
      status: "failed",
      reason: "attempts_exhausted",
      claimedAt: null,
      recordedAt: null,
    });
  },
);

it("leaves live retries and another school's failed job untouched", async () => {
  const { schoolId, eventId, read } = await setup();
  const add = vi.fn(async () => undefined);
  const recover = (data: { schoolId: string; eventId: string }, failed: boolean) =>
    recoverPushes({
      add,
      getJob: async () => ({ name: "push.send", data, isFailed: async () => failed }),
    });
  await recover({ schoolId, eventId }, false);
  expect((await read()).status).toBe("pending");
  const warning = vi.spyOn(log, "warn");
  await recover({ schoolId: randomUUID(), eventId }, true);
  expect((await read()).status).toBe("pending");
  expect(add).not.toHaveBeenCalled();
  expect(warning).toHaveBeenCalledOnce();
});

it("does not overwrite a fresh claim taken while it asked Redis about a stale one", async () => {
  const { schoolId, eventId, job, read } = await setup();
  const claim = (claimedAt: Date) =>
    withSchool(schoolId, (tx) =>
      tx.pushEvent.update({ where: { id: eventId }, data: { status: "processing", claimedAt } }),
    );
  await claim(new Date(+now() - 120_000));
  const add = vi.fn(async () => undefined);
  const isFailed = vi.fn(async () => {
    await claim(now());
    return true;
  });
  await recoverPushes({ add, getJob: async () => ({ name: "push.send", data: job, isFailed }) });
  expect(isFailed).toHaveBeenCalledOnce();
  expect(add).not.toHaveBeenCalled();
  expect(await read()).toMatchObject({ status: "processing", claimedAt: now(), reason: null });
});
