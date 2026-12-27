import { receiptJobSchema, type WaSendJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { Queue, Worker } from "bullmq";
import { z } from "zod";
import { log } from "../log.js";
import { queueWarning, runJob } from "../run-job.js";
import { renderReceipt } from "./jobs.js";
import { sweepReceipts } from "./sweep.js";

export async function registerSweep(queue: Queue) {
  // Every minute in UTC and IST.
  await queue.upsertJobScheduler(
    "outbox.sweep",
    { pattern: "* * * * *", tz: "UTC" },
    {
      name: "outbox.sweep",
      data: {},
      opts: {
        attempts: 3,
        backoff: { type: "exponential", delay: 30000 },
        removeOnComplete: true,
        removeOnFail: false,
      },
    },
  );
}

// A live worker can reconnect to an empty Redis. The scheduled job itself
// cannot recover the missing scheduler, so check it independently.
export async function restoreSweep(queue: Queue, scan: () => Promise<void>) {
  if (await queue.getJobScheduler("outbox.sweep")) return;
  await registerSweep(queue);
  await scan();
}

type Scan = (at: Date) => Promise<void>;
export async function scanOutbox(...scans: Scan[]) {
  const at = now();
  const results = await Promise.allSettled(scans.map((scan) => scan(at)));
  const errors = results.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
  if (errors.length) throw new AggregateError(errors, "Outbox scan failed");
}

export async function startReceipts(others: Scan[], send: (job: WaSendJob) => Promise<void>) {
  const connection = { url: z.url().parse(process.env.REDIS_URL), connectTimeout: 2000 };
  let started = false;
  const queue = new Queue("receipts", {
    connection: {
      ...connection,
      commandTimeout: 5000,
      retryStrategy: (attempt: number) =>
        started || attempt <= 3 ? Math.min(attempt * 250, 5000) : null,
    },
  });
  const warn = queueWarning("receipts");
  queue.on("error", warn);
  try {
    await registerSweep(queue);
    started = true;
  } catch (error) {
    await queue.close();
    throw error;
  }
  const scan = () => scanOutbox((at) => sweepReceipts(queue, at), ...others);
  const worker = new Worker<unknown>(
    "receipts",
    (job) =>
      runJob("receipts", job, async (last) => {
        if (job.name === "outbox.sweep") {
          z.strictObject({}).parse(job.data);
          return await scan();
        }
        const data = receiptJobSchema.parse(job.data);
        if (job.name !== "receipt.render" || job.id !== data.receiptFileId) throw Error();
        const message = await renderReceipt(data, undefined, last);
        // The receipt is ready either way. The sweeper adds a send that Redis refuses.
        if (message) await send(message).catch(warn);
      }),
    { connection },
  );
  worker.on("error", warn);
  let checking: Promise<void> | undefined;
  function check(work: () => Promise<void>) {
    checking ??= work()
      .catch((error) => log.warn("scan_failed", { queue: "receipts" }, error))
      .finally(() => {
        checking = undefined;
      });
  }
  check(scan);
  const timer = setInterval(() => check(() => restoreSweep(queue, scan)), 60_000);
  return async () => {
    clearInterval(timer);
    await worker.close();
    await checking;
    await queue.close();
  };
}
