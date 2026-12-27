import type { Tx } from "@ds/db";
import {
  type FailedJobs,
  type JobTask,
  jobTaskSchema,
  pushJobSchema,
  receiptJobSchema,
  reportJobSchema,
  waJobSchema,
} from "@ds/shared/contract";
import { z } from "zod";
import { AppError } from "../../../plugins/errors.js";
import type { JobReader, StoredJob } from "./reader.js";
import type { failedJobsQuerySchema } from "./schema.js";

const size = 25;
const scheduleJobSchema = z.strictObject({ schoolId: z.uuid(), enrollmentId: z.uuid() });
const empty = z.strictObject({});
const shapes: Record<Exclude<JobTask, "unknown">, z.ZodType<Record<string, string>>> = {
  "whatsapp.send": waJobSchema,
  "whatsapp.inbound": waJobSchema,
  "whatsapp.connect": waJobSchema,
  "whatsapp.health": waJobSchema,
  "whatsapp.hourly": empty,
  "push.send": pushJobSchema,
  "push.receipts": empty,
  "receipt.render": receiptJobSchema,
  "outbox.sweep": empty,
  "report.export": reportJobSchema,
  "schedule.generate": scheduleJobSchema,
  nightly: empty,
  "subscription.expire": empty,
};

/** Jobs carry IDs only. Show nothing of a payload that doesn't look like one of ours. */
function describe({ name, data }: StoredJob) {
  const task = jobTaskSchema.safeParse(name).data ?? "unknown";
  const ids = task === "unknown" ? null : shapes[task].safeParse(data);
  if (task === "unknown" || !ids?.success)
    return { task: "unknown" as const, schoolId: null, recordId: null };
  const { schoolId = null, ...record } = ids.data;
  return { task, schoolId, recordId: Object.values(record)[0] ?? null };
}

/** One page of the jobs that gave up. Reading them changes nothing. */
export async function failedJobs(
  jobs: JobReader,
  { queue, page }: z.infer<typeof failedJobsQuerySchema>,
  platform: <T>(read: (tx: Tx) => Promise<T>) => Promise<T>,
): Promise<FailedJobs> {
  let counts: FailedJobs["counts"];
  let stored: StoredJob[];
  try {
    counts = await jobs.counts();
    // One more than a page tells whether another page follows.
    stored = await jobs.failed(queue, page * size, (page + 1) * size);
  } catch (cause) {
    const message = "The job list is unavailable. Try again later.";
    throw new AppError(503, "SERVICE_UNAVAILABLE", message, { cause });
  }
  const items = stored.slice(0, size).map((job) => ({ ...job, ...describe(job) }));
  const ids = [...new Set(items.flatMap(({ schoolId }) => (schoolId ? [schoolId] : [])))];
  const schools = ids.length
    ? await platform((tx) =>
        tx.school.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
      )
    : [];
  return {
    counts,
    items: items.map(({ id, task, schoolId, recordId, tries, failedAt }) => ({
      id: id.slice(0, 200),
      task,
      schoolId,
      schoolName: schools.find((school) => school.id === schoolId)?.name ?? null,
      recordId,
      tries,
      failedAt: failedAt?.toISOString() ?? null,
    })),
    nextPage: stored.length > size ? page + 1 : null,
  };
}
