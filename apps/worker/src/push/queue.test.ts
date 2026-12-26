import { randomUUID } from "node:crypto";
import { disconnectDatabase, withSchool } from "@ds/db";
import { makePhone, resetTestDb } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { now } from "@ds/shared/time";
import { Queue } from "bullmq";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { log } from "../log.js";
import { plainSchool } from "../whatsapp/fixtures.js";
import { addEvent, readEvent } from "./fixtures.js";
import { startPush } from "./queue.js";

beforeAll(resetTestDb);
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

it("sends waiting events on start and puts a refusal straight into the failed jobs", async () => {
  const { schoolId, trainerId, ownerId } = await plainSchool();
  const holiday = { entity: "school_holiday", entityId: randomUUID(), action: "create" };
  const alert = {
    entity: "whatsapp_account",
    entityId: randomUUID(),
    action: "whatsapp_action_needed",
  };
  const good = await addEvent(schoolId, trainerId, "schedule_changed", holiday);
  const bad = await addEvent(schoolId, ownerId, "whatsapp_action_needed", alert);
  await withSchool(schoolId, async (tx) => {
    await makePhone(tx, { schoolId, userId: trainerId }, now(), "trainer-phone");
    await makePhone(tx, { schoolId, userId: ownerId }, now(), "owner-phone");
  });
  const driver = new FakePush();
  driver.refuse.set("owner-phone", "InvalidCredentials");
  const name = `push-test-${randomUUID()}`;
  const queue = new Queue(name, { connection: { url: process.env.REDIS_URL } });
  const errors = vi.spyOn(log, "error");
  const stop = await startPush(driver, name);
  try {
    await expect.poll(() => queue.getFailedCount(), { timeout: 5_000 }).toBe(1);
    await expect.poll(async () => (await readEvent(schoolId, good)).status).toBe("recorded");
    expect([...driver.records.keys()].sort()).toEqual([good, bad].sort());
    expect(await readEvent(schoolId, bad)).toMatchObject({
      status: "failed",
      reason: "InvalidCredentials",
    });
    const [failed] = await queue.getFailed();
    expect(failed).toMatchObject({
      id: bad,
      name: "push.send",
      data: { schoolId, eventId: bad },
      attemptsMade: 1,
      failedReason: "push job failed",
    });
    expect(JSON.stringify(failed?.asJSON())).not.toMatch(/owner-phone|InvalidCredentials/);
    // We learn about both, each once. The refused push says why.
    expect(errors.mock.calls.map(([event]) => event).sort()).toEqual([
      "job_failed",
      "whatsapp_action_needed",
    ]);
    const [, about, cause] = errors.mock.calls.find(([event]) => event === "job_failed") ?? [];
    expect(about).toEqual({ queue: "push", job: "push.send", attempt: 1, schoolId, recordId: bad });
    expect(cause).toMatchObject({ code: "InvalidCredentials" });
    // A finished job leaves nothing behind.
    expect(await queue.getJob(good)).toBeUndefined();
  } finally {
    await stop();
    await queue.obliterate({ force: true });
    await queue.close();
  }
}, 15_000);
