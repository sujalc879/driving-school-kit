import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setting } from "@ds/shared/settings";
import { Queue, Worker } from "bullmq";
import { z } from "zod";
import { queueWarning, runJob } from "./run-job.js";

const heartbeat = "heartbeat";
/** Docker looks at the age of this file to see whether the worker still works. */
export const signOfLife = join(tmpdir(), "driving-school-worker");
const payloadSchema = z.strictObject({});

export async function registerHeartbeat(queue: Queue, every = 30_000) {
  await queue.upsertJobScheduler(
    heartbeat,
    { every },
    {
      name: heartbeat,
      data: {},
      opts: {
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: 10,
        removeOnFail: 10,
      },
    },
  );
}

export async function startHeartbeat(queueName = heartbeat, every = 30_000) {
  const url = setting("REDIS_URL", z.url({ protocol: /^rediss?$/ }));
  const connection = { url, connectTimeout: 2_000 };
  const queue = new Queue(queueName, {
    connection: {
      ...connection,
      commandTimeout: 5_000,
      retryStrategy: (attempt: number) => (attempt <= 3 ? 250 * attempt : null),
    },
  });
  const warn = queueWarning("heartbeat");
  queue.on("error", warn);

  try {
    await registerHeartbeat(queue, every);
    const worker = new Worker<unknown, void>(
      queueName,
      (job) =>
        runJob("heartbeat", job, async () => {
          if (job.name !== heartbeat) throw new Error("Unexpected heartbeat job name");
          payloadSchema.parse(job.data);
          await writeFile(signOfLife, "");
        }),
      { connection },
    );
    worker.on("error", warn);
    return { queue, worker };
  } catch (error) {
    await queue.close();
    throw error;
  }
}
