import { randomUUID } from "node:crypto";
import { disconnectDatabase } from "@ds/db";
import { resetTestDb } from "@ds/db/test";
import { FakeWhatsapp, fakeWebhook } from "@ds/integrations/whatsapp";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectedSchool, nextPhone } from "./fixtures.js";
import { processWhatsapp } from "./queue.js";
import { sweepWhatsapp, type WhatsappQueue } from "./sweep.js";

const start = "2027-01-04T03:00:00.000Z";
const later = "2027-01-04T03:02:00.001Z";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const retained = (name: string, data: unknown, failed: boolean) =>
  ({ name, data, isFailed: async () => failed }) as unknown as Awaited<
    ReturnType<WhatsappQueue["getJob"]>
  >;
function fakeQueue() {
  const add = vi.fn(async () => {});
  const getJob = vi.fn<WhatsappQueue["getJob"]>(async () => undefined);
  return { add, getJob, queue: { add, getJob } as unknown as WhatsappQueue };
}

it("recovers a stored event that Redis lost and closes one that used every attempt", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const stop = { messages: [fakeWebhook.message(now(), { phone: ravi.phoneE164 }, "STOP")] };
  const [callbackId = ""] = await school.store(stop);
  const job = { schoolId: school.schoolId, callbackId };
  const read = () =>
    school.within((tx) => tx.whatsappCallback.findUniqueOrThrow({ where: { id: callbackId } }));
  const { add, getJob, queue } = fakeQueue();
  await sweepWhatsapp(queue, "fake", now());
  expect(add).not.toHaveBeenCalled();

  setTestNow(later);
  await sweepWhatsapp(queue, "fake", now());
  expect(add.mock.calls).toEqual([
    [
      "whatsapp.inbound",
      job,
      {
        jobId: `inbound-${callbackId}`,
        delay: 0,
        attempts: 3,
        backoff: { type: "exponential", delay: 30000 },
        removeOnComplete: true,
        removeOnFail: false,
      },
    ],
  ]);
  // A job that is still queued, or one that belongs to another record, is left alone.
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const other of [
    retained("whatsapp.inbound", job, false),
    retained("whatsapp.send", job, true),
    retained("whatsapp.inbound", { ...job, schoolId: randomUUID() }, true),
    retained("whatsapp.inbound", { ...job, callbackId: randomUUID() }, true),
  ]) {
    getJob.mockResolvedValueOnce(other);
    await sweepWhatsapp(queue, "fake", now());
    expect((await read()).status).toBe("pending");
  }
  expect(warning).toHaveBeenCalledTimes(3);
  warning.mockRestore();
  expect(add).toHaveBeenCalledOnce();

  getJob.mockResolvedValueOnce(retained("whatsapp.inbound", job, true));
  await sweepWhatsapp(queue, "fake", now());
  expect(await read()).toMatchObject({ status: "failed", errorCode: "processing_failed" });
  expect((await read()).payloadEnc).toMatch(/^v1\./);
});

it("scans every school when one queue call fails", async () => {
  const schools = [await connectedSchool(), await connectedSchool()];
  for (const school of schools)
    await school.store({ messages: [fakeWebhook.message(now(), { phone: nextPhone() }, "Hi")] });
  setTestNow(later);
  const { add, queue } = fakeQueue();
  add.mockRejectedValueOnce(new Error("queue unavailable"));
  await expect(sweepWhatsapp(queue, "fake", now())).rejects.toThrow("WhatsApp recovery incomplete");
  expect(add).toHaveBeenCalledTimes(2);
});

it("processes a stored event from its job and refuses an unknown one", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const [callbackId = ""] = await school.store({
    messages: [fakeWebhook.message(now(), { phone: ravi.phoneE164 }, "STOP")],
  });
  const driver = new FakeWhatsapp();
  const job = { schoolId: school.schoolId, callbackId };
  expect(await processWhatsapp(job, driver, false)).toEqual([]);
  expect((await school.person(ravi.id)).optedOutAt).toEqual(now());
  expect(await processWhatsapp(job, driver, false)).toEqual([]);
  expect(driver.calls).toEqual([]);
});
