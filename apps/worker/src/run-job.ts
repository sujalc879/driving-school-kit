import type { LogFields } from "@ds/integrations/monitoring";
import { now } from "@ds/shared/time";
import { DelayedError, type Job, UnrecoverableError } from "bullmq";
import { z } from "zod";
import { log } from "./log.js";

type Running = Pick<Job<unknown>, "name" | "data" | "attemptsMade" | "opts">;
const ids = z.record(z.string(), z.unknown()).transform(({ schoolId, ...record }) => ({
  schoolId: z.uuid().safeParse(schoolId).data,
  recordId: Object.values(record).find((id) => z.uuid().safeParse(id).success) as string,
}));

/**
 * Run one job and write down how it ended. Redis keeps the text of a failed job's error, so
 * it only gets a fixed sentence. The reason goes to our log. After the last try it also goes
 * to Sentry, because the job then stays in the list of failed jobs.
 */
export async function runJob<T>(
  queue: NonNullable<LogFields["queue"]>,
  job: Running,
  work: (last: boolean) => Promise<T>,
): Promise<T> {
  const last = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
  const about = {
    queue,
    job: job.name,
    attempt: job.attemptsMade + 1,
    ...ids.safeParse(job.data).data,
  };
  const start = performance.now();
  try {
    const result = await work(last);
    log.info("job_done", { ...about, ms: Math.round(performance.now() - start) });
    return result;
  } catch (error) {
    // The job waits for its time. BullMQ expects this signal unchanged.
    if (error instanceof DelayedError) throw error;
    const final = last || error instanceof UnrecoverableError;
    if (final) log.error("job_failed", about, error);
    else log.warn("job_retry", about, error);
    const text = `${queue} job failed`;
    throw error instanceof UnrecoverableError ? new UnrecoverableError(text) : new Error(text);
  }
}

/** Report a lost connection once a minute at most. BullMQ repeats the event for every try. */
export function queueWarning(queue: NonNullable<LogFields["queue"]>) {
  let last = 0;
  return (error?: unknown) => {
    const time = +now();
    if (time - last < 60_000) return;
    last = time;
    log.warn("redis_unavailable", { queue }, error);
  };
}
