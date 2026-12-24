import type { Tx } from "@ds/db";
import { whatsappDestination } from "@ds/shared";
import type { ReceiptJob, ReportJob, WaJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";

type Job = { schoolId: string; eventId: string } | ReceiptJob | ReportJob | WaJob;
type Entry = { job: Job; sendAfter?: Date };
export type Publish = (job: Job, sendAfter?: Date) => Promise<void>;

// Scope the list to a single transaction, including when a calendar write retries.
// PostgreSQL remains the durable source if the process exits or Redis is down.
const batches = new WeakMap<Tx, Entry[]>();

export async function collectJobs<T>(tx: Tx, work: (tx: Tx) => Promise<T>) {
  const events: Entry[] = [];
  batches.set(tx, events);
  try {
    return { result: await work(tx), events };
  } finally {
    batches.delete(tx);
  }
}

export function enqueueReceipt(tx: Tx, job: ReceiptJob) {
  batches.get(tx)?.push({ job });
}
export function enqueueReport(tx: Tx, job: ReportJob) {
  batches.get(tx)?.push({ job });
}
export function enqueueWhatsapp(tx: Tx, job: WaJob, sendAfter?: Date) {
  batches.get(tx)?.push({ job, sendAfter });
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
  for (const row of rows) events?.push({ job: { schoolId: source.schoolId, eventId: row.id } });
}

export async function publishAll(events: Entry[], publish: Publish) {
  const sent = await Promise.allSettled(
    events.map(async ({ job, sendAfter }) => (sendAfter ? publish(job, sendAfter) : publish(job))),
  );
  if (sent.some((job) => job.status === "rejected")) console.warn("Outbox enqueue deferred");
}
export async function afterCommit<T>(
  work: () => Promise<{ result: T; events: Entry[] }>,
  publish: Publish,
) {
  const { result, events } = await work();
  await publishAll(events, publish);
  return result;
}
function destination(job: Job) {
  if ("exportId" in job) return { name: "reports", task: "report.export", jobId: job.exportId };
  if ("receiptFileId" in job)
    return { name: "receipts", task: "receipt.render", jobId: job.receiptFileId };
  if ("eventId" in job) return { name: "classroom", task: "push.send", jobId: job.eventId };
  return { name: "whatsapp", ...whatsappDestination(job) };
}
export function publisher(app: FastifyInstance): Publish {
  const queues = new Map<string, Queue>();
  app.addHook("onClose", async () => {
    await Promise.all([...queues.values()].map((queue) => queue.close()));
  });
  return async (job, sendAfter) => {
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
        delay: sendAfter ? Math.max(0, +sendAfter - +now()) : 0,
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
