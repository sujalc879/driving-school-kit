import type { Tx } from "@ds/db";
import type { ReceiptJob, ReportJob } from "@ds/shared/contract";
import { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";

type Job = { schoolId: string; eventId: string } | ReceiptJob | ReportJob;
export type Publish = (job: Job) => Promise<void>;

// Scope the list to a single transaction, including when a calendar write retries.
// PostgreSQL remains the durable source if the process exits or Redis is down.
const batches = new WeakMap<Tx, Job[]>();

export async function collectJobs<T>(tx: Tx, work: (tx: Tx) => Promise<T>) {
  const events: Job[] = [];
  batches.set(tx, events);
  try {
    return { result: await work(tx), events };
  } finally {
    batches.delete(tx);
  }
}

export function enqueueReceipt(tx: Tx, job: ReceiptJob) {
  batches.get(tx)?.push(job);
}
export function enqueueReport(tx: Tx, job: ReportJob) {
  batches.get(tx)?.push(job);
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
  publish: Publish,
) {
  const { result, events } = await work();
  const sent = await Promise.allSettled(events.map(async (event) => publish(event)));
  if (sent.some((job) => job.status === "rejected")) console.warn("Outbox enqueue deferred");
  return result;
}
function destination(job: Job) {
  if ("exportId" in job) return { name: "reports", task: "report.export", jobId: job.exportId };
  if ("receiptFileId" in job)
    return { name: "receipts", task: "receipt.render", jobId: job.receiptFileId };
  return { name: "classroom", task: "push.send", jobId: job.eventId };
}
export function publisher(app: FastifyInstance): Publish {
  const queues = new Map<string, Queue>();
  app.addHook("onClose", async () => {
    await Promise.all([...queues.values()].map((queue) => queue.close()));
  });
  return async (job: Job) => {
    if (process.env.NODE_ENV === "test") return;
    const { name, task, jobId } = destination(job);
    let queue = queues.get(name);
    if (!queue) {
      queue = new Queue(name, {
        connection: {
          url: process.env.REDIS_URL,
          connectTimeout: 2000,
          commandTimeout: 3000,
          maxRetriesPerRequest: 1,
          retryStrategy: (attempt: number) => (attempt <= 3 ? 250 * attempt : null),
        },
      });
      queue.on("error", () => console.warn("Outbox queue unavailable"));
      queues.set(name, queue);
    }
    try {
      await queue.add(task, job, {
        jobId,
        attempts: 3,
        backoff: { type: "exponential", delay: 30000 },
        removeOnComplete: true,
        removeOnFail: false,
      });
    } catch (error) {
      if (queues.get(name) === queue) {
        queues.delete(name);
        await queue.close();
      }
      throw error;
    }
  };
}
