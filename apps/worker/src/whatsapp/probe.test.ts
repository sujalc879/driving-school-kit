import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Prisma } from "@ds/db";
import { makeSignup, resetTestDb } from "@ds/db/test";
import {
  FakeWhatsapp,
  fakeWebhook,
  openWhatsapp,
  sealWhatsapp,
  WhatsappError,
  whatsappDigest,
} from "@ds/integrations/whatsapp";
import { challengeText } from "@ds/shared";
import type { WaJob } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { type ConnectedSchool, connectedSchool, nextPhone } from "./fixtures.js";
import { processWhatsapp } from "./queue.js";
import { Deferred, sendMessage } from "./send.js";
import { sweepWhatsapp, type WhatsappQueue } from "./sweep.js";

const start = "2027-01-04T03:00:00.000Z";
const at = (seconds: number) =>
  setTestNow(new Date(+new Date(start) + seconds * 1000).toISOString());
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const phrase = "TEST 7K3M-Q9XD";
/** Save a requested test the way the API does. Real phrases are random and never repeat. */
async function request(
  school: ConnectedSchool,
  text = phrase,
  data: Partial<Prisma.WhatsappAttemptUncheckedCreateInput> = {},
) {
  const id = randomUUID();
  const { schoolId } = school;
  await school.within(async (tx) => {
    await makeSignup(tx, schoolId, now(), {
      id,
      kind: "test",
      stage: "pending",
      generationId: school.account.generationId,
      stateHash: whatsappDigest(challengeText(text) ?? "", schoolId, "challenge"),
      inputEnc: sealWhatsapp(text, schoolId, "test", id),
      completedAt: null,
      expiresAt: new Date(+now() + 600_000),
      ...data,
    });
  });
  return id;
}
const attempt = (school: ConnectedSchool, id: string) =>
  school.within((tx) => tx.whatsappAttempt.findUniqueOrThrow({ where: { id } }));
const account = (school: ConnectedSchool) =>
  school.within((tx) => tx.whatsappAccount.findFirstOrThrow());
const say = (from: { phone?: string; userId?: string }, text = phrase) => ({
  messages: [fakeWebhook.message(now(), from, text)],
});
const unproven = (school: ConnectedSchool) =>
  school.within((tx) =>
    tx.whatsappAccount.update({
      where: { id: school.account.id },
      data: { status: "connecting", testPassedAt: null, connectedAt: null },
    }),
  );
async function run(jobs: WaJob[], driver: FakeWhatsapp) {
  const next: WaJob[] = [];
  for (const job of jobs) next.push(...(await processWhatsapp(job, driver, false)));
  return next;
}

it("binds the test to its sender and activates only after the reply is delivered", async () => {
  const school = await connectedSchool();
  const { schoolId } = school;
  await unproven(school);
  const id = await request(school);
  const owner = nextPhone();
  const driver = new FakeWhatsapp();

  const jobs = await school.receive(say({ phone: owner }, " test 7k3m q9xd "));
  expect(jobs).toEqual([{ schoolId, messageId: expect.any(String) }]);
  const matched = await attempt(school, id);
  expect(matched.stage).toBe("matched");
  expect(openWhatsapp(matched.inputEnc ?? "", schoolId, "recipient", id)).toBe(owner);
  const rows = await school.within((tx) => tx.message.findMany());
  expect(rows).toMatchObject([
    {
      relatedType: "m7_owner_test",
      relatedId: id,
      direction: "out",
      kind: "text",
      studentId: null,
      status: "queued",
    },
  ]);
  // Neither the phrase nor the owner's number is kept in a readable record.
  expect(JSON.stringify([rows, matched])).not.toMatch(new RegExp(`7K3M|${owner.slice(1)}`, "i"));

  // Sending the phrase again does not create a second reply.
  expect(await school.receive(say({ phone: owner }))).toEqual([]);
  expect(await run(jobs, driver)).toEqual([]);
  await run(jobs, driver);
  expect(driver.sent).toEqual([
    { kind: "owner_confirmation", to: owner, correlationId: rows[0]?.id },
  ]);
  expect(await attempt(school, id)).toMatchObject({ stage: "sent", inputEnc: null });
  expect((await account(school)).testPassedAt).toBeNull();

  await school.receive({ statuses: [fakeWebhook.status(now(), driver.status(0, "sent"))] });
  expect((await account(school)).testPassedAt).toBeNull();
  at(5);
  const checks = await school.receive({
    statuses: [fakeWebhook.status(now(), driver.status(0, "delivered"))],
  });
  expect(checks).toEqual([{ schoolId, accountId: school.account.id }]);
  expect(await attempt(school, id)).toMatchObject({ stage: "completed", completedAt: now() });
  expect((await account(school)).status).toBe("connecting");
  await run(checks, driver);
  expect(await account(school)).toMatchObject({ status: "connected", testPassedAt: now() });
  // A later read report proves nothing new.
  expect(
    await school.receive({ statuses: [fakeWebhook.status(now(), driver.status(0, "read"))] }),
  ).toEqual([]);
});

it("explains why a sender can't be used and never replies to them", async () => {
  const school = await connectedSchool();
  const waWabaId = school.account.wabaId;
  const stopped = await school.student({ optedOutAt: now() });
  const first = await school.student({ waUserId: "IN.1", waWabaId });
  await school.student({ waUserId: "IN.2", waWabaId });
  for (const [errorCode, text, from] of [
    ["number_hidden", "TEST 2222-222A", { userId: "IN.77" }],
    ["sender_opted_out", "TEST 2222-222B", { phone: stopped.phoneE164 }],
    ["sender_unclear", "TEST 2222-222C", { phone: first.phoneE164, userId: "IN.2" }],
  ] as const) {
    const id = await request(school, text);
    expect(await school.receive(say(from, text)), errorCode).toEqual([]);
    expect(await attempt(school, id)).toMatchObject({ stage: "failed", errorCode, inputEnc: null });
  }
  // The number tests itself when it is not yet known as the sender's own.
  await school.within((tx) =>
    tx.whatsappAccount.update({
      where: { id: school.account.id },
      data: { displayPhone: "+919999900555" },
    }),
  );
  const id = await request(school);
  await school.receive(say({ phone: "+919999900555" }));
  expect(await attempt(school, id)).toMatchObject({ errorCode: "same_number" });
  expect(await school.within((tx) => tx.message.count())).toBe(0);
});

it("ignores a wrong, late, replaced or other number's phrase without storing it", async () => {
  const school = await connectedSchool();
  const id = await request(school);
  await school.receive(say({ phone: nextPhone() }, "TEST 2222-2222"));
  expect((await attempt(school, id)).stage).toBe("pending");
  // It looks like a phrase but matches nothing, so it is an ordinary reply.
  expect(await school.within((tx) => tx.message.count({ where: { direction: "in" } }))).toBe(1);

  at(600);
  expect(await school.receive(say({ phone: nextPhone() }))).toEqual([]);
  expect((await attempt(school, id)).stage).toBe("pending");
  setTestNow(start);
  await school.within((tx) =>
    tx.whatsappAttempt.update({ where: { id }, data: { stage: "superseded", inputEnc: null } }),
  );
  expect(await school.receive(say({ phone: nextPhone() }))).toEqual([]);

  const other = await connectedSchool();
  const older = await other.within((tx) => makeSignup(tx, other.schoolId, now()));
  const stale = await request(other, phrase, { generationId: older.id });
  expect(await other.receive(say({ phone: nextPhone() }))).toEqual([]);
  expect((await attempt(other, stale)).stage).toBe("pending");
  const texts = await school.within((tx) => tx.message.findMany({ select: { body: true } }));
  expect(texts).toEqual([{ body: "TEST 2222-2222" }]);
});

it("lets the owner try again after a refused reply and accepts late proof of a lost one", async () => {
  const school = await connectedSchool();
  await unproven(school);
  const driver = new FakeWhatsapp();
  const refused = await request(school);
  const first = await school.receive(say({ phone: nextPhone() }));
  driver.failNext = new WhatsappError("meta_131047");
  await run(first, driver);
  expect(await attempt(school, refused)).toMatchObject({
    stage: "failed",
    errorCode: "reply_failed",
  });
  expect(driver.sent).toEqual([]);

  const again = "TEST 9999-9999";
  const lost = await request(school, again);
  const second = await school.receive(say({ phone: nextPhone() }, again));
  driver.failNext = new WhatsappError("delivery_uncertain", false, true);
  await run(second, driver);
  await run(second, driver);
  expect(driver.calls.filter((call) => call === "send")).toHaveLength(2);
  expect(await attempt(school, lost)).toMatchObject({ stage: "sent", inputEnc: null });
  const [job] = second;
  const messageId = job && "messageId" in job ? job.messageId : "";
  expect(await school.read(messageId)).toMatchObject({ status: "queued", uncertainAt: now() });
  const proof = { id: "wamid.late", status: "delivered", biz_opaque_callback_data: messageId };
  expect(await school.receive({ statuses: [fakeWebhook.status(now(), proof)] })).toHaveLength(1);
  expect(await school.read(messageId)).toMatchObject({ status: "delivered", uncertainAt: null });
  expect((await account(school)).testPassedAt).toEqual(now());
  // The test screen shows these results. They are not student message alerts.
  expect(await school.within((tx) => tx.pushEvent.count())).toBe(0);
});

it("drops the reply when the test, the number or the plan ended first", async () => {
  for (const [skipReason, end] of [
    [
      "test_ended",
      (school: ConnectedSchool, id: string) =>
        school.within((tx) =>
          tx.whatsappAttempt.update({
            where: { id },
            data: { stage: "superseded", inputEnc: null },
          }),
        ),
    ],
    [
      "sender_changed",
      (school: ConnectedSchool) =>
        school.within(async (tx) => {
          const { id: generationId } = await makeSignup(tx, school.schoolId, now());
          await tx.whatsappAccount.updateMany({ data: { generationId } });
        }),
    ],
    [
      "whatsapp_not_connected",
      (school: ConnectedSchool) =>
        school.within((tx) => tx.whatsappAccount.updateMany({ data: { status: "disconnected" } })),
    ],
    [
      "school_read_only",
      (school: ConnectedSchool) =>
        school.within((tx) => tx.school.updateMany({ data: { planExpiresAt: now() } })),
    ],
  ] as const) {
    const school = await connectedSchool();
    const id = await request(school);
    const jobs = await school.receive(say({ phone: nextPhone() }));
    await end(school, id);
    const driver = new FakeWhatsapp();
    await run(jobs, driver);
    expect(driver.calls, skipReason).toEqual([]);
    const [reply] = await school.within((tx) => tx.message.findMany());
    expect(reply).toMatchObject({ status: "skipped", skipReason, claimId: null });
  }
});

it("hands a reply to Meta at most once, whatever stops the worker", async () => {
  const school = await connectedSchool();
  const { schoolId } = school;
  await request(school);
  const [job] = await school.receive(say({ phone: nextPhone() }));
  if (!job || !("messageId" in job)) throw Error();
  const { messageId } = job;
  const driver = new FakeWhatsapp();
  const set = (data: Prisma.MessageUncheckedUpdateInput) =>
    school.within((tx) => tx.message.update({ where: { id: messageId }, data }));

  // Too early: go back in the queue until it is due.
  await set({ sendAfter: new Date(+now() + 60_000) });
  await expect(sendMessage(job, driver, false)).rejects.toEqual(
    new Deferred(new Date("2027-01-04T03:01:00.000Z")),
  );
  await set({ sendAfter: now() });

  // A temporary refusal is definite, so the same row can try again.
  driver.failNext = new WhatsappError("meta_130429", true);
  await expect(sendMessage(job, driver, false)).rejects.toThrow(
    "WhatsApp message was not accepted",
  );
  expect(await school.read(messageId)).toMatchObject({
    status: "queued",
    dispatchStartedAt: null,
    claimId: null,
    errorCode: "meta_130429",
  });

  // Two workers race while the first waits for Meta.
  const send = vi.spyOn(driver, "send");
  send.mockImplementationOnce(async () => {
    await sendMessage(job, driver, false);
    at(121);
    await sendMessage(job, driver, false);
    throw new Error("the process stopped here");
  });
  const { queue, add } = fakeQueue();
  await Promise.all([sendMessage(job, driver, false), sendMessage(job, driver, false)]);
  expect(send).toHaveBeenCalledOnce();
  expect(await school.read(messageId)).toMatchObject({ uncertainAt: now(), claimId: null });

  // The same row with a stale claim after the marker is closed as uncertain, not sent again.
  await set({
    uncertainAt: null,
    claimId: randomUUID(),
    claimedAt: new Date(start),
    dispatchStartedAt: new Date(start),
  });
  await sweepWhatsapp(queue, "fake", now());
  expect(await school.read(messageId)).toMatchObject({
    status: "queued",
    uncertainAt: now(),
    errorCode: "delivery_uncertain",
  });
  at(600);
  await sweepWhatsapp(queue, "fake", now());
  await sendMessage(job, driver, true);
  expect(send).toHaveBeenCalledOnce();
  expect(add).not.toHaveBeenCalledWith("whatsapp.send", expect.anything(), expect.anything());
  expect(schoolId).toBe(job.schoolId);
});

function fakeQueue(failed?: { name: string; data: unknown }) {
  const add = vi.fn(async (_name: string, _data: unknown, _options: unknown) => {});
  const getJob = vi.fn(async (_id: string) =>
    failed ? { ...failed, isFailed: async () => true } : undefined,
  );
  return { add, getJob, queue: { add, getJob } as unknown as WhatsappQueue };
}

it("recovers lost sign-ups and replies, and ends the ones that ran out of time", async () => {
  const school = await connectedSchool();
  const { schoolId } = school;
  const open = await request(school);
  const signup = await school.within((tx) =>
    makeSignup(tx, schoolId, now(), {
      stage: "exchanged",
      completedAt: null,
      inputEnc: "v1.secret",
    }),
  );
  const [reply] = await school.receive(say({ phone: nextPhone() }));
  const later = await request(school, "TEST 2222-2222");
  at(601);
  const { queue, add } = fakeQueue();
  await sweepWhatsapp(queue, "fake", now());
  expect(add.mock.calls.map(([name, data]) => [name, data])).toEqual([
    ["whatsapp.connect", { schoolId, attemptId: signup.id }],
    ["whatsapp.send", reply],
  ]);
  expect(await attempt(school, later)).toMatchObject({ stage: "expired", inputEnc: null });
  expect((await attempt(school, open)).stage).toBe("matched");

  // Jobs that used every attempt end their records instead of leaving them open.
  const exhausted = (name: string, data: unknown) => fakeQueue({ name, data }).queue;
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  await sweepWhatsapp(
    exhausted("whatsapp.connect", { schoolId, attemptId: signup.id }),
    "fake",
    now(),
  );
  expect(await attempt(school, signup.id)).toMatchObject({
    stage: "failed",
    errorCode: "provider_unavailable",
    inputEnc: null,
  });
  await sweepWhatsapp(exhausted("whatsapp.send", reply), "fake", now());
  warning.mockRestore();
  const messageId = reply && "messageId" in reply ? reply.messageId : "";
  expect(await school.read(messageId)).toMatchObject({
    status: "failed",
    errorCode: "attempts_exhausted",
  });
  expect(await attempt(school, open)).toMatchObject({ stage: "failed", errorCode: "reply_failed" });
});
