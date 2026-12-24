import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Prisma, withSchool } from "@ds/db";
import { makeSignup, resetTestDb } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { FakeWhatsapp, type Health, WhatsappError } from "@ds/integrations/whatsapp";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordPush } from "../push.js";
import { type ConnectedSchool, connectedSchool } from "./fixtures.js";
import { assess, checkHealth } from "./health.js";
import { scheduleHealth, sweepWhatsapp, type WhatsappQueue } from "./sweep.js";

const start = "2027-01-04T03:00:00.000Z";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const good = new FakeWhatsapp().currentHealth;
const withTemplate = (status: Health["templates"][number]["status"]): Health => ({
  ...good,
  templates: good.templates.map((t, i) => (i === 3 ? { ...t, status } : t)),
});
const read = (school: ConnectedSchool) =>
  school.within((tx) => tx.whatsappAccount.findFirstOrThrow());
const alerts = (school: ConnectedSchool) =>
  school.within((tx) =>
    tx.pushEvent.findMany({
      where: { kind: "whatsapp_action_needed" },
      include: { source: true },
    }),
  );
const set = (school: ConnectedSchool, data: Prisma.WhatsappAccountUncheckedUpdateInput) =>
  school.within((tx) => tx.whatsappAccount.update({ where: { id: school.account.id }, data }));
async function check(school: ConnectedSchool, health: Partial<Health> = {}, final = false) {
  const driver = new FakeWhatsapp();
  driver.currentHealth = { ...good, ...health };
  await checkHealth({ schoolId: school.schoolId, accountId: school.account.id }, driver, final);
  return read(school);
}
const unproven = {
  status: "connecting",
  billingStatus: "unknown",
  testPassedAt: null,
  connectedAt: null,
} as const;

it("asks for every kind of evidence before a first connection and treats later loss as a problem", () => {
  const at = new Date(start);
  const fresh = { connectedAt: null, testPassedAt: at };
  const settled = { connectedAt: at, testPassedAt: at };
  for (const [health, reason] of [
    [withTemplate("pending"), "templates_pending"],
    [{ ...good, templates: [] }, "templates_pending"],
    [{ ...good, billing: "unknown" }, "billing_unknown"],
    [{ ...good, billing: "missing" }, "billing_missing"],
    [{ ...good, numberReady: false }, "number_not_ready"],
  ] as [Health, string][]) {
    expect(assess(fresh, health), reason).toEqual({ status: "connecting", reason });
    expect(assess(settled, health), reason).toEqual({ status: "action_needed", reason });
  }
  // These need the owner or us from the start.
  for (const [health, reason] of [
    [withTemplate("rejected"), "template_rejected"],
    [withTemplate("paused"), "template_paused"],
    [withTemplate("disabled"), "template_disabled"],
    [{ ...good, quality: "RED" }, "quality_low"],
  ] as [Health, string][])
    for (const account of [fresh, settled])
      expect(assess(account, health)).toEqual({ status: "action_needed", reason });
  expect(assess({ connectedAt: null, testPassedAt: null }, good)).toEqual({
    status: "connecting",
    reason: "test_pending",
  });
  for (const quality of ["GREEN", "YELLOW", "UNKNOWN", null])
    expect(assess(fresh, { ...good, quality })).toEqual({ status: "connected", reason: null });
});

it("activates a new connection only when the last check passes", async () => {
  const school = await connectedSchool();
  await set(school, unproven);
  expect(await check(school, withTemplate("pending"))).toMatchObject({
    status: "connecting",
    statusReason: "templates_pending",
    billingStatus: "confirmed",
    qualityRating: "GREEN",
    lastCheckedAt: now(),
    connectedAt: null,
  });
  expect(await check(school)).toMatchObject({ statusReason: "test_pending", connectedAt: null });
  // Repeating a good answer is not proof of the missing test.
  expect((await check(school)).status).toBe("connecting");
  await set(school, { testPassedAt: now() });
  expect(await check(school)).toMatchObject({
    status: "connected",
    statusReason: null,
    connectedAt: now(),
    healthDueAt: new Date("2027-01-04T04:05:00.000Z"),
  });
  expect(await alerts(school)).toEqual([]);
  const audit = await school.within((tx) =>
    tx.auditLog.findMany({ where: { entity: "whatsapp_account" }, orderBy: { at: "asc" } }),
  );
  // Three changes. The repeated check changed nothing and is not audited.
  expect(audit).toHaveLength(3);
  expect(audit.map((row) => row.after)).toEqual(
    expect.arrayContaining([
      { status: "connected", reason: null, quality: "GREEN", billing: "confirmed" },
    ]),
  );
});

it("records one notification on a health transition", async () => {
  const school = await connectedSchool();
  const bad = { numberReady: false };
  for (let i = 0; i < 3; i++)
    expect(await check(school, bad)).toMatchObject({
      status: "action_needed",
      statusReason: "number_not_ready",
    });
  const [first, ...more] = await alerts(school);
  expect(more).toEqual([]);
  expect(first).toMatchObject({
    recipientId: school.ownerId,
    source: {
      entity: "whatsapp_account",
      entityId: school.account.id,
      actorId: null,
      before: { status: "connected" },
      after: { status: "action_needed", reason: "number_not_ready" },
    },
  });
  // A different problem is news. The same one again is not.
  await check(school, { billing: "missing" });
  await check(school, { billing: "missing" });
  expect(await alerts(school)).toHaveLength(2);
  // A correction restores the connection with its original proof.
  expect(await check(school)).toMatchObject({
    status: "connected",
    connectedAt: school.account.connectedAt,
    testPassedAt: school.account.testPassedAt,
  });
  expect(await alerts(school)).toHaveLength(2);
  await check(school, withTemplate("paused"));
  expect(await alerts(school)).toHaveLength(3);

  // Only an active owner of a school that isn't read-only gets the push.
  const eventId = first?.id ?? "";
  const push = new FakePush();
  await recordPush({ schoolId: school.schoolId, eventId }, push);
  expect(push.records.get(eventId)).toEqual({
    eventId,
    recipientId: school.ownerId,
    kind: "whatsapp_action_needed",
  });
  const refused = async (data: Prisma.PushEventUncheckedCreateInput) => {
    const row = await school.within((tx) => tx.pushEvent.create({ data }));
    const other = new FakePush();
    await recordPush({ schoolId: school.schoolId, eventId: row.id }, other);
    expect(other.records.size).toBe(0);
  };
  const base = { schoolId: school.schoolId, kind: "whatsapp_action_needed" };
  await refused({ ...base, recipientId: school.trainerId, sourceId: first?.sourceId ?? "" });
  const unrelated = await school.within((tx) =>
    tx.auditLog.create({
      data: {
        schoolId: school.schoolId,
        entity: "message",
        entityId: randomUUID(),
        action: "whatsapp_action_needed",
      },
    }),
  );
  await refused({ ...base, recipientId: school.ownerId, sourceId: unrelated.id });
  await school.within((tx) =>
    tx.school.update({ where: { id: school.schoolId }, data: { planStatus: "suspended" } }),
  );
  const [, second] = await alerts(school);
  const other = new FakePush();
  await recordPush({ schoolId: school.schoolId, eventId: second?.id ?? "" }, other);
  expect(other.records.size).toBe(0);
});

it("reports lost access and never mistakes an outage for an answer", async () => {
  const school = await connectedSchool();
  const driver = new FakeWhatsapp();
  const job = { schoolId: school.schoolId, accountId: school.account.id };
  const before = await read(school);
  for (const final of [false, true]) {
    driver.failNext = new WhatsappError("provider_unavailable", true);
    await expect(checkHealth(job, driver, final)).rejects.toThrow("WhatsApp health check failed");
  }
  expect(await read(school)).toEqual({
    ...before,
    healthDueAt: new Date("2027-01-04T04:05:00.000Z"),
  });
  // An unproven account stays unproven through an outage.
  await set(school, unproven);
  driver.failNext = new WhatsappError("provider_unavailable", true);
  await expect(checkHealth(job, driver, true)).rejects.toThrow();
  expect((await read(school)).status).toBe("connecting");

  for (const [code, statusReason] of [
    ["meta_190", "token_revoked"],
    ["phone_mismatch", "number_missing"],
    ["meta_200", "access_lost"],
  ] as const) {
    driver.failNext = new WhatsappError(code);
    await checkHealth(job, driver, false);
    expect(await read(school)).toMatchObject({ status: "action_needed", statusReason });
  }
  expect(await alerts(school)).toHaveLength(3);
});

it("keeps earlier billing proof when Meta leaves it out, but not when Meta denies it", async () => {
  const school = await connectedSchool();
  expect(await check(school, { billing: "unknown" })).toMatchObject({
    status: "connected",
    billingStatus: "confirmed",
  });
  expect(await check(school, { billing: "missing" })).toMatchObject({ billingStatus: "missing" });
  expect(await check(school, { billing: "unknown" })).toMatchObject({
    status: "action_needed",
    statusReason: "billing_unknown",
  });
});

it("ignores an answer about a replaced number or an unfinished setup", async () => {
  const school = await connectedSchool();
  const { schoolId, account } = school;
  const job = { schoolId, accountId: account.id };
  const driver = new FakeWhatsapp();
  vi.spyOn(driver, "health").mockImplementationOnce(async () => {
    await withSchool(schoolId, async (tx) => {
      const { id: generationId } = await makeSignup(tx, schoolId, now());
      await tx.whatsappAccount.update({
        where: { id: account.id },
        data: { ...unproven, generationId, wabaId: "waba-new", phoneNumberId: "phone-new" },
      });
    });
    return { ...good, quality: "RED" };
  });
  await checkHealth(job, driver, false);
  expect(await read(school)).toMatchObject({ status: "connecting", lastCheckedAt: now() });
  expect((await read(school)).statusReason).toBeNull();

  const { generationId } = await read(school);
  await school.within((tx) =>
    tx.whatsappAttempt.update({
      where: { id: generationId ?? "" },
      data: { stage: "subscribed", completedAt: null },
    }),
  );
  await checkHealth(job, driver, false);
  expect(driver.calls).toEqual([]);
});

it("polls new connections with a growing pause and settled ones every hour", async () => {
  const first = await connectedSchool();
  const second = await connectedSchool();
  const offline = await connectedSchool();
  await set(offline, { status: "disconnected" });
  await set(second, { ...unproven, healthDueAt: now() });
  const add = vi.fn(async (_name: string, _data: object, _options: object) => {});
  const queue = { add, getJob: async () => undefined } as unknown as WhatsappQueue;
  const accounts = () =>
    add.mock.calls.map(([, data]) => (data as { accountId: string }).accountId);

  await scheduleHealth(queue, "fake");
  expect(accounts().sort()).toEqual([first.account.id, second.account.id].sort());
  expect(add.mock.calls[0]).toMatchObject([
    "whatsapp.health",
    {},
    { jobId: `health-${accounts()[0]}`, removeOnComplete: true, removeOnFail: true },
  ]);
  add.mockClear();
  await scheduleHealth(queue, "meta");
  expect(add).not.toHaveBeenCalled();
  await sweepWhatsapp(queue, "fake", now());
  expect(accounts()).toEqual([second.account.id]);

  const pauses: number[] = [];
  for (const minute of [0, 6, 20, 240]) {
    setTestNow(new Date(+new Date(start) + minute * 60_000).toISOString());
    const { healthDueAt } = await check(second, withTemplate("pending"));
    pauses.push((+(healthDueAt ?? 0) - +now()) / 60_000);
  }
  expect(pauses).toEqual([1, 3, 10, 30]);
});
