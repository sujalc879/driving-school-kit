import { pushDriver } from "@ds/integrations/push";
import { pushJobSchema } from "@ds/shared/contract";
import { Queue, UnrecoverableError, Worker } from "bullmq";
import { z } from "zod";
import { deliverPush, PushRefused } from "./deliver.js";
import { checkPushReceipts } from "./receipts.js";
import { recoverPushes } from "./recover.js";

const receipts = "push.receipts";
export async function registerReceiptCheck(queue: Queue) {
  // Every 15 minutes, at the same minutes in UTC and IST.
  await queue.upsertJobScheduler(
    receipts,
    { pattern: "*/15 * * * *", tz: "UTC" },
    {
      name: receipts,
      data: {},
      opts: {
        attempts: 3,
        backoff: { type: "exponential", delay: 30000 },
        removeOnComplete: true,
        // It repeats, so a long outage must not pile up failures.
        removeOnFail: 10,
      },
    },
  );
}

/** Redis can lose the schedule while this worker is running. */
export async function restoreReceiptCheck(queue: Queue) {
  if (!(await queue.getJobScheduler(receipts))) await registerReceiptCheck(queue);
}

export async function startPush(driver = pushDriver(), name = "push") {
  const connection = { url: z.url().parse(process.env.REDIS_URL), connectTimeout: 2000 };
  let registered = false;
  const queue = new Queue(name, {
    connection: {
      ...connection,
      commandTimeout: 5000,
      // Fail startup promptly, but allow a running scanner to outlive a Redis restart.
      retryStrategy: (attempt: number) =>
        registered || attempt <= 3 ? Math.min(attempt * 250, 5000) : null,
    },
  });
  const warn = () => console.error("Push queue unavailable");
  queue.on("error", warn);
  try {
    await registerReceiptCheck(queue);
    registered = true;
  } catch (error) {
    await queue.close();
    throw error;
  }
  const worker = new Worker<unknown>(
    name,
    async (job) => {
      try {
        if (job.name === receipts) {
          z.strictObject({}).parse(job.data);
          return await checkPushReceipts(driver);
        }
        const data = pushJobSchema.parse(job.data);
        if (job.name !== "push.send" || job.id !== data.eventId) throw Error();
        await deliverPush(data, driver, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
      } catch (error) {
        // Nothing that Expo said goes to Redis. A refusal goes straight to the failed jobs.
        if (error instanceof PushRefused) throw new UnrecoverableError("Push was refused");
        throw Error("Push job failed");
      }
    },
    // One slow answer from Expo must not hold up other pushes.
    { connection, concurrency: 5 },
  );
  worker.on("error", warn);
  let scanning: Promise<void> | undefined;
  function scan() {
    scanning ??= restoreReceiptCheck(queue)
      .then(() => recoverPushes(queue))
      .catch(warn)
      .finally(() => {
        scanning = undefined;
      });
  }
  scan();
  const timer = setInterval(scan, 60_000);
  return async () => {
    clearInterval(timer);
    await worker.close();
    await scanning;
    await queue.close();
  };
}
