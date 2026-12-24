import { withSchool } from "@ds/db";
import { whatsappDestination } from "@ds/shared";
import { type WaJob, waJobSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { Queue } from "bullmq";
import { eachSchool, pageSize, pages } from "../paging.js";

export type WhatsappQueue = Pick<Queue, "add" | "getJob">;
export const staleBefore = (at: Date) => new Date(+at - 120_000);

export async function addWhatsapp(queue: Pick<Queue, "add">, job: WaJob, sendAfter?: Date) {
  const { task, jobId } = whatsappDestination(job);
  await queue.add(task, job, {
    jobId,
    delay: sendAfter ? Math.max(0, +sendAfter - +now()) : 0,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    removeOnComplete: true,
    removeOnFail: false,
  });
}

/** Add a job that Redis lost. Return true if the record's own job used up its attempts. */
async function recover(queue: WhatsappQueue, job: WaJob) {
  const { task, jobId } = whatsappDestination(job);
  const retained = await queue.getJob(jobId);
  if (!retained) {
    await addWhatsapp(queue, job);
    return false;
  }
  if (!(await retained.isFailed())) return false;
  const data = waJobSchema.safeParse(retained.data);
  const found = data.success && whatsappDestination(data.data);
  if (
    retained.name === task &&
    found &&
    found.jobId === jobId &&
    data.data.schoolId === job.schoolId
  )
    return true;
  console.warn("WhatsApp recovery job does not match its record");
  return false;
}

async function recoverCallbacks(queue: WhatsappQueue, schoolId: string, at: Date) {
  await pages(
    (cursor) =>
      withSchool(schoolId, (tx) =>
        tx.whatsappCallback.findMany({
          where: { id: { gt: cursor }, status: "pending", createdAt: { lt: staleBefore(at) } },
          orderBy: { id: "asc" },
          take: pageSize,
          select: { id: true },
        }),
      ),
    async ({ id }) => {
      if (!(await recover(queue, { schoolId, callbackId: id }))) return;
      // The payload stays for review and keeps blocking a send it could affect.
      await withSchool(schoolId, (tx) =>
        tx.whatsappCallback.updateMany({
          where: { id, status: "pending" },
          data: { status: "failed", errorCode: "processing_failed" },
        }),
      );
    },
  );
}

/** Run every scan for every school. One failure doesn't stop the others. */
export async function sweepWhatsapp(queue: WhatsappQueue, at: Date) {
  let failed = false;
  await eachSchool(async (schoolId) => {
    for (const scan of [recoverCallbacks])
      await scan(queue, schoolId, at).catch(() => {
        failed = true;
      });
  });
  if (failed) throw Error("WhatsApp recovery incomplete");
}
