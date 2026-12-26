import type { Monitor } from "@ds/integrations/monitoring";
import { jobQueueSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { JobReader } from "./modules/admin/jobs/reader.js";

/** A job should start within seconds. Ten minutes mean that the worker stopped or can't keep up. */
const limit = 10;

/**
 * Look for jobs that nobody takes. The API does this, because a stopped worker can't report
 * itself. Sentry sends one email for each queue and repeats it only when it comes back.
 */
export async function checkQueues(jobs: Pick<JobReader, "oldestWaiting">, log: Monitor) {
  for (const queue of jobQueueSchema.options) {
    const since = await jobs.oldestWaiting(queue);
    const minutes = since ? Math.floor((+now() - +since) / 60_000) : 0;
    if (minutes >= limit) log.error("queue_stuck", { queue, minutes });
  }
}

/** Check once a minute until the API stops. */
export function watchQueues(jobs: Pick<JobReader, "oldestWaiting">, log: Monitor) {
  const timer = setInterval(() => {
    checkQueues(jobs, log).catch((error) => log.warn("queues_unknown", {}, error));
  }, 60_000);
  return () => clearInterval(timer);
}
