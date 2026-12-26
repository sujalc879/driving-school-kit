import { randomUUID } from "node:crypto";
import { disconnectDatabase } from "@ds/db";
import { resetTestDb } from "@ds/db/test";
import { setTestNow } from "@ds/shared/time";
import { DelayedError, type Processor, UnrecoverableError } from "bullmq";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { startHeartbeat } from "./heartbeat.js";
import { log } from "./log.js";
import { startPush } from "./push/queue.js";
import { startReceipts } from "./receipts/queue.js";
import { startReports } from "./reports/queue.js";
import { queueWarning, runJob } from "./run-job.js";
import { startSchedule } from "./schedule.js";
import { startWhatsapp } from "./whatsapp/queue.js";

const consumers = vi.hoisted(() => new Map<string, unknown>());
vi.mock("bullmq", async (original) => {
  class Queue {
    on() {}
    async upsertJobScheduler() {}
    async getJobScheduler() {
      return {};
    }
    async close() {}
  }
  class Worker extends Queue {
    constructor(name: string, processor: unknown) {
      super();
      consumers.set(name, processor);
    }
  }
  return { ...(await original<typeof import("bullmq")>()), Queue, Worker };
});

beforeAll(resetTestDb);
afterAll(async () => {
  setTestNow(null);
  await resetTestDb();
  await disconnectDatabase();
});
const secret = "Ravi +919999912345";
const job = (attemptsMade: number, data: unknown = {}, name = "receipt.render") =>
  ({ id: "1", name, data, attemptsMade, opts: { attempts: 3 } }) as never;

it("reports the last failed try of a job once, in every queue", async () => {
  const { queue, worker } = await startHeartbeat();
  const reports = await startReports();
  const whatsapp = await startWhatsapp();
  const stops = [
    await startSchedule(),
    await startPush(),
    await startReceipts([], async () => {}),
    reports.close,
    whatsapp.close,
    () => worker.close(),
    () => queue.close(),
  ];
  const warn = vi.spyOn(log, "warn");
  const error = vi.spyOn(log, "error");
  try {
    expect([...consumers.keys()].sort()).toEqual(
      ["classroom", "heartbeat", "push", "receipts", "reports", "whatsapp"].sort(),
    );
    for (const [name, processor] of consumers) {
      const run = processor as Processor;
      for (const tries of [0, 1, 2]) {
        const failed = await run(job(tries, { phone: secret }, "unknown.job")).catch((e) => e);
        // This text and its stack are all that Redis gets to see.
        expect(failed.message, name).toBe(`${name} job failed`);
        expect(failed.cause, name).toBeUndefined();
        expect(warn, name).toHaveBeenCalledTimes(Math.min(tries + 1, 2));
        expect(error, name).toHaveBeenCalledTimes(tries === 2 ? 1 : 0);
      }
      const about = { queue: name, job: "unknown.job", attempt: 3 };
      expect(error).toHaveBeenCalledWith(
        "job_failed",
        expect.objectContaining(about),
        expect.any(Error),
      );
      warn.mockClear();
      error.mockClear();
    }
  } finally {
    vi.restoreAllMocks();
    for (const stop of stops) await stop();
  }
});

it("names the record of a job and keeps BullMQ's own signals", async () => {
  const info = vi.spyOn(log, "info");
  const warn = vi.spyOn(log, "warn");
  const error = vi.spyOn(log, "error");
  const ids = { schoolId: randomUUID(), receiptFileId: randomUUID() };
  expect(await runJob("receipts", job(0, ids), async (last) => last)).toBe(false);
  expect(await runJob("receipts", job(2, ids), async (last) => last)).toBe(true);
  const about = {
    queue: "receipts",
    job: "receipt.render",
    schoolId: ids.schoolId,
    recordId: ids.receiptFileId,
    ms: expect.any(Number),
  };
  expect(info.mock.calls).toEqual([
    ["job_done", { ...about, attempt: 1 }],
    ["job_done", { ...about, attempt: 3 }],
  ]);

  // A message that is not due yet goes back into the queue. That is no failure.
  const later = new DelayedError();
  const wait = runJob("whatsapp", job(2), async () => {
    throw later;
  });
  await expect(wait).rejects.toBe(later);
  expect(error).not.toHaveBeenCalled();

  // A refusal is final on the first try. BullMQ must see that too.
  const refused = runJob("push", job(0), async () => {
    throw new UnrecoverableError(secret);
  });
  await expect(refused).rejects.toThrow(new UnrecoverableError("push job failed"));
  await expect(refused).rejects.toBeInstanceOf(UnrecoverableError);
  expect(error).toHaveBeenCalledOnce();
  expect(warn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it("mentions a lost Redis once a minute", () => {
  const warn = vi.spyOn(log, "warn");
  const lost = queueWarning("push");
  for (const second of ["00", "30", "59"]) {
    setTestNow(`2027-01-04T06:00:${second}+05:30`);
    lost(new Error(secret));
  }
  expect(warn).toHaveBeenCalledTimes(1);
  setTestNow("2027-01-04T06:01:00+05:30");
  lost(new Error(secret));
  expect(warn).toHaveBeenCalledTimes(2);
  vi.restoreAllMocks();
});
