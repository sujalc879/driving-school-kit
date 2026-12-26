import { type JobQueue, jobQueueSchema } from "@ds/shared/contract";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

export type StoredJob = {
  id: string;
  name: string;
  data: unknown;
  tries: number;
  failedAt: Date | null;
};
/** Read-only access to the jobs that BullMQ kept after their last try. */
export interface JobReader {
  counts(): Promise<Record<JobQueue, number>>;
  /** Newest first. */
  failed(queue: JobQueue, start: number, end: number): Promise<StoredJob[]>;
  /** Since when the oldest job has been waiting for a worker. */
  oldestWaiting(queue: JobQueue): Promise<Date | null>;
  close(): Promise<void>;
}

export function bullJobs(url = process.env.REDIS_URL, prefix = "bull"): JobReader {
  let open: { redis: Redis; queues: Record<JobQueue, Queue> } | undefined;
  function queues() {
    if (open) return open.queues;
    const redis = new Redis(url ?? "", {
      lazyConnect: true,
      connectTimeout: 2000,
      commandTimeout: 3000,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => (attempt <= 3 ? 250 * attempt : null),
    });
    redis.on("error", () => {
      /* Each request reports its own failure. */
    });
    const queue = (name: JobQueue) => {
      // Looking at a queue must not write to it.
      const opened = new Queue(name, { connection: redis, prefix, skipMetasUpdate: true });
      opened.on("error", () => {});
      return opened;
    };
    open = {
      redis,
      queues: {
        whatsapp: queue("whatsapp"),
        push: queue("push"),
        receipts: queue("receipts"),
        reports: queue("reports"),
        classroom: queue("classroom"),
      },
    };
    return open.queues;
  }
  /** Don't keep a connection that gave up. The next request opens a new one. */
  async function using<T>(work: (all: Record<JobQueue, Queue>) => Promise<T>) {
    try {
      return await work(queues());
    } catch (error) {
      await close();
      throw error;
    }
  }
  async function close() {
    const closing = open;
    open = undefined;
    if (!closing) return;
    await Promise.allSettled(Object.values(closing.queues).map((queue) => queue.close()));
    closing.redis.disconnect();
  }
  return {
    counts: () =>
      using(async (all) => {
        const counts = await Promise.all(
          jobQueueSchema.options.map(async (name) => [name, await all[name].getFailedCount()]),
        );
        return Object.fromEntries(counts);
      }),
    failed: (name, start, end) =>
      using(async (all) =>
        (await all[name].getFailed(start, end)).map((job) => ({
          id: String(job.id),
          name: job.name,
          data: job.data,
          tries: job.attemptsMade,
          failedAt: job.finishedOn ? new Date(job.finishedOn) : null,
        })),
      ),
    oldestWaiting: (name) =>
      using(async (all) => {
        const [job] = await all[name].getJobs(["waiting"], 0, 0, true);
        // A retry or a planned job starts to wait when its delay ends.
        return job ? new Date(job.timestamp + (job.delay || job.opts.delay || 0)) : null;
      }),
    close,
  };
}
