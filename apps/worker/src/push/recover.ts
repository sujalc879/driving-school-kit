import { withSchool } from "@ds/db";
import { type PushJob, pushJobSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { JobsOptions } from "bullmq";
import { log } from "../log.js";
import { eachSchool } from "../paging.js";
import { claimable } from "./deliver.js";

type RecoveryQueue = {
  add(name: "push.send", data: PushJob, opts: JobsOptions): Promise<unknown>;
  getJob(
    id: string,
  ): Promise<{ name: string; data: unknown; isFailed(): Promise<boolean> } | undefined>;
};

/**
 * Add a job for every waiting event that has none. This also picks up the alerts that
 * other workers save with their own changes.
 */
export async function recoverPushes(queue: RecoveryQueue) {
  const at = now();
  await eachSchool(
    async (schoolId) => {
      const pending = await withSchool(schoolId, (tx) =>
        tx.pushEvent.findMany({
          where: claimable(at),
          take: 100,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, status: true, claimedAt: true },
        }),
      );
      for (const { id: eventId, status, claimedAt } of pending) {
        // A retained job owns its stable ID. A database outage on the final
        // attempt can leave its outbox row behind even after BullMQ gave up.
        const job = await queue.getJob(eventId);
        if (job) {
          if (!(await job.isFailed())) continue;
          const data = pushJobSchema.safeParse(job.data);
          if (
            job.name !== "push.send" ||
            !data.success ||
            data.data.schoolId !== schoolId ||
            data.data.eventId !== eventId
          ) {
            log.warn("job_mismatch", { queue: "push", schoolId, recordId: eventId });
            continue;
          }
          // Compare the exact claim we scanned. A concurrent claim, completion
          // or skip must survive the trip to Redis. Keep the failed job intact.
          await withSchool(schoolId, (tx) =>
            tx.pushEvent.updateMany({
              where: { id: eventId, status, claimedAt },
              data: { status: "failed", claimedAt: null, reason: "attempts_exhausted" },
            }),
          );
          continue;
        }
        await queue.add(
          "push.send",
          { schoolId, eventId },
          {
            jobId: eventId,
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: true,
            removeOnFail: false,
          },
        );
      }
    },
    { pushEvents: { some: claimable(at) } },
  );
}
