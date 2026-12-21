import type { Tx } from "@ds/db";
import { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";

type Job = { schoolId: string; eventId: string };

// Scope the list to a single transaction, including when a calendar write retries.
// PostgreSQL remains the durable source if the process exits or Redis is down.
const batches = new WeakMap<Tx, Job[]>();

export async function collectPushes<T>(tx: Tx, work: (tx: Tx) => Promise<T>) {
  const events: Job[] = [];
  batches.set(tx, events);
  try {
    return { result: await work(tx), events };
  } finally {
    batches.delete(tx);
  }
}

export async function enqueuePush(
  tx: Tx,
  sourceId: string,
  recipients: string | string[],
  kind: "new_student" | "schedule_changed",
) {
  if (!recipients.length) return;
  const source = await tx.auditLog.findUniqueOrThrow({
    where: { id: sourceId },
    select: { schoolId: true, actorId: true, at: true },
  });
  const ids = typeof recipients === "string" ? [recipients] : recipients;
  const data = ids
    .filter((id) => id !== source.actorId)
    .map((recipientId) => ({
      schoolId: source.schoolId,
      createdAt: source.at,
      sourceId,
      recipientId,
      kind,
    }));
  if (!data.length) return;
  const rows = await tx.pushEvent.createManyAndReturn({
    data,
    skipDuplicates: true,
    select: { id: true },
  });
  const events = batches.get(tx);
  for (const row of rows) events?.push({ schoolId: source.schoolId, eventId: row.id });
}

export async function afterCommit<T>(
  work: () => Promise<{ result: T; events: Job[] }>,
  publish: (job: Job) => Promise<void>,
) {
  const { result, events } = await work();
  const sent = await Promise.allSettled(events.map(async (event) => publish(event)));
  if (sent.some((job) => job.status === "rejected")) console.warn("Push enqueue deferred");
  return result;
}
export function publisher(app: FastifyInstance) {
  let queue: Queue | undefined;
  app.addHook("onClose", async () => {
    await queue?.close();
  });
  return async (job: Job) => {
    if (process.env.NODE_ENV === "test") return;
    if (!queue) {
      queue = new Queue("classroom", {
        connection: {
          url: process.env.REDIS_URL,
          connectTimeout: 2000,
          commandTimeout: 3000,
          maxRetriesPerRequest: 1,
          retryStrategy: (attempt: number) => (attempt <= 3 ? 250 * attempt : null),
        },
      });
      queue.on("error", () => console.warn("Push queue unavailable"));
    }
    const active = queue;
    try {
      await active.add("push.send", job, {
        jobId: job.eventId,
        attempts: 3,
        backoff: { type: "exponential", delay: 30000 },
        removeOnComplete: true,
      });
    } catch (error) {
      // A failed initial Redis handshake must not poison future requests.
      if (queue === active) {
        queue = undefined;
        await active.close();
      }
      throw error;
    }
  };
}
