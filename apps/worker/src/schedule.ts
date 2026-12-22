import { generateSessions, withPlatform, withSchool } from "@ds/db";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { now, today } from "@ds/shared/time";
import { type JobsOptions, Queue, Worker } from "bullmq";
import { z } from "zod";
import { claimable, pushSchema, recordPush } from "./push.js";

const schema = z.strictObject({ schoolId: z.uuid(), enrollmentId: z.uuid() });
type Job = z.infer<typeof schema>;
type Sink = {
  add(
    name: "push.send" | "schedule.generate",
    data: Job | z.infer<typeof pushSchema>,
    opts: JobsOptions,
  ): Promise<unknown>;
};
type RecoveryQueue = Sink & {
  getJob(
    id: string,
  ): Promise<{ name: string; data: unknown; isFailed(): Promise<boolean> } | undefined>;
};
const retry = {
  attempts: 3,
  backoff: { type: "exponential", delay: 30000 },
  removeOnComplete: 1000,
  removeOnFail: false,
};
export async function registerSchedule(queue: Queue) {
  // 19:00 UTC = 00:30 IST the next day.
  await queue.upsertJobScheduler(
    "schedule.generate",
    { pattern: "0 19 * * *", tz: "UTC" },
    { name: "nightly", data: {}, opts: retry },
  );
}
export async function generateForEnrollment({ schoolId, enrollmentId }: Job) {
  return withSchool(schoolId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM schools FOR UPDATE`;
    const at = now();
    const school = await tx.school.findFirst({ select: { planStatus: true, planExpiresAt: true } });
    if (!school || isSchoolReadOnly(school.planStatus, school.planExpiresAt, at)) return;
    const active = await tx.enrollment.findFirst({
      where: {
        id: enrollmentId,
        status: "active",
        trainer: { isActive: true, role: "trainer" },
        student: { archivedAt: null },
      },
      select: { id: true },
    });
    if (active) return generateSessions(tx, enrollmentId, "regenerate", null, at);
  });
}
async function pages(
  read: (cursor?: string) => Promise<{ id: string }[]>,
  visit: (id: string) => Promise<void>,
) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await read(cursor);
    for (const row of rows) await visit(row.id);
    if (rows.length < 100) return;
    cursor = rows.at(-1)?.id;
  }
}
const page = (gt?: string) => ({
  where: { id: { gt } },
  take: 100,
  orderBy: { id: "asc" as const },
  select: { id: true },
});
async function eachSchool(visit: (schoolId: string) => Promise<void>) {
  await pages((cursor) => withPlatform((tx) => tx.school.findMany(page(cursor))), visit);
}
export async function recoverPushes(queue: RecoveryQueue) {
  await eachSchool(async (schoolId) => {
    const pending = await withSchool(schoolId, (tx) =>
      tx.pushEvent.findMany({
        where: claimable(now()),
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
        const data = pushSchema.safeParse(job.data);
        if (
          job.name !== "push.send" ||
          !data.success ||
          data.data.schoolId !== schoolId ||
          data.data.eventId !== eventId
        ) {
          console.warn("Push recovery job does not match the outbox event");
          continue;
        }
        // Compare the exact claim we scanned. A concurrent claim, completion
        // or skip must survive the trip to Redis. Keep the failed job intact.
        await withSchool(schoolId, (tx) =>
          tx.pushEvent.updateMany({
            where: { id: eventId, status, claimedAt },
            data: { status: "failed", claimedAt: null },
          }),
        );
        continue;
      }
      await queue.add(
        "push.send",
        { schoolId, eventId },
        { ...retry, jobId: eventId, removeOnComplete: true },
      );
    }
  });
}
export async function scheduleNightly(queue: Sink) {
  const day = today();
  await eachSchool(async (schoolId) => {
    await pages(
      (cursor) =>
        withSchool(schoolId, (tx) =>
          tx.enrollment.findMany({
            ...page(cursor),
            where: { id: { gt: cursor }, status: "active" },
          }),
        ),
      async (enrollmentId) => {
        await queue.add(
          "schedule.generate",
          { schoolId, enrollmentId },
          { ...retry, jobId: [schoolId, enrollmentId, day].join("-") },
        );
      },
    );
  });
}
export async function alertOwner({ schoolId, enrollmentId }: Job, runDay: string) {
  await withSchool(schoolId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM schools FOR UPDATE`;
    const owner = await tx.user.findFirst({
      where: { role: "owner", isActive: true },
      select: { id: true },
    });
    if (!owner) return;
    const existing = await tx.auditLog.findFirst({
      where: {
        entity: "enrollment",
        entityId: enrollmentId,
        action: "schedule_failed",
        after: { path: ["runDay"], equals: runDay },
      },
      select: { id: true },
    });
    if (existing) return;
    const at = now();
    const log = await tx.auditLog.create({
      data: {
        schoolId,
        entity: "enrollment",
        entityId: enrollmentId,
        action: "schedule_failed",
        at,
        after: { runDay },
      },
    });
    await tx.pushEvent.create({
      data: {
        schoolId,
        recipientId: owner.id,
        kind: "schedule_failed",
        sourceId: log.id,
        createdAt: at,
      },
    });
  });
}
export async function startSchedule() {
  const connection = { url: z.url().parse(process.env.REDIS_URL), connectTimeout: 2000 };
  let registered = false;
  const queue = new Queue("classroom", {
    connection: {
      ...connection,
      commandTimeout: 5000,
      // Fail startup promptly, but allow a running scanner to outlive a Redis restart.
      retryStrategy: (attempt: number) =>
        registered || attempt <= 3 ? Math.min(attempt * 250, 5000) : null,
    },
  });
  const warn = () => console.error("Classroom queue unavailable");
  queue.on("error", warn);
  try {
    await registerSchedule(queue);
    registered = true;
  } catch (error) {
    await queue.close();
    throw error;
  }
  const worker = new Worker<unknown>(
    "classroom",
    async (job) => {
      const last = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      try {
        if (job.name === "nightly") {
          z.strictObject({}).parse(job.data);
          return await scheduleNightly(queue);
        }
        if (job.name === "push.send")
          return await recordPush(pushSchema.parse(job.data), undefined, last);
        if (job.name !== "schedule.generate") throw Error();
        const data = schema.parse(job.data);
        try {
          await generateForEnrollment(data);
        } catch (error) {
          if (last) {
            const runDay = z.iso.date().safeParse(job.id?.slice(-10));
            await alertOwner(data, runDay.success ? runDay.data : today());
          }
          throw error;
        }
      } catch {
        throw Error("Classroom job failed");
      }
    },
    { connection },
  );
  worker.on("error", warn);
  let scanning: Promise<void> | undefined;
  function scan() {
    scanning ??= recoverPushes(queue)
      .catch(warn)
      .finally(() => {
        scanning = undefined;
      });
  }
  scan();
  const timer = setInterval(scan, 60000);
  return async () => {
    clearInterval(timer);
    await worker.close();
    await scanning;
    await queue.close();
  };
}
