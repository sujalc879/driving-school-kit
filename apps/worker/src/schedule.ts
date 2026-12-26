import { generateSessions, withSchool } from "@ds/db";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { now, today } from "@ds/shared/time";
import { type JobsOptions, Queue, Worker } from "bullmq";
import { z } from "zod";
import { eachSchool, page, pages } from "./paging.js";

const schema = z.strictObject({ schoolId: z.uuid(), enrollmentId: z.uuid() });
type Job = z.infer<typeof schema>;
type Sink = {
  add(name: "schedule.generate", data: Job, opts: JobsOptions): Promise<unknown>;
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
      async ({ id: enrollmentId }) => {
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
  return async () => {
    await worker.close();
    await queue.close();
  };
}
