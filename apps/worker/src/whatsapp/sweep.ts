import { withSchool } from "@ds/db";
import type { WhatsappDriver } from "@ds/integrations/whatsapp";
import { whatsappDestination } from "@ds/shared";
import { type WaJob, waJobSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { Queue } from "bullmq";
import { log } from "../log.js";
import { eachSchool, pageSize, pages } from "../paging.js";
import { failSignup, signupStages } from "./connect.js";
import { staleBefore } from "./records.js";
import { abandonSend, failUnsent, unsent } from "./send.js";

export type WhatsappQueue = Pick<Queue, "add" | "getJob">;
type Scan = { queue: WhatsappQueue; schoolId: string; driver: DriverName; at: Date };
type DriverName = WhatsappDriver["name"];

export async function addWhatsapp(queue: Pick<Queue, "add">, job: WaJob, sendAfter?: Date) {
  const { task, jobId } = whatsappDestination(job);
  await queue.add(task, job, {
    jobId,
    delay: sendAfter ? Math.max(0, +sendAfter - +now()) : 0,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    removeOnComplete: true,
    // Keep a job that gave up for review. A health check repeats, so it must not block the next.
    removeOnFail: "accountId" in job,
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
  log.warn("job_mismatch", { queue: "whatsapp", schoolId: job.schoolId });
  return false;
}

async function recoverCallbacks({ queue, schoolId, at }: Scan) {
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

/** End unused sign-ups and tests, and continue a sign-up whose worker stopped. */
async function recoverAttempts({ queue, schoolId, at }: Scan) {
  const before = staleBefore(at);
  await withSchool(schoolId, (tx) =>
    tx.whatsappAttempt.updateMany({
      where: {
        OR: [
          { stage: "pending", expiresAt: { lte: at } },
          // A reply that was never reported as delivered stops counting after a day.
          {
            stage: { in: ["matched", "sent"] },
            expiresAt: { lte: new Date(+at - 86_400_000) },
          },
        ],
      },
      data: { stage: "expired", inputEnc: null },
    }),
  );
  const rows = await withSchool(schoolId, (tx) =>
    tx.whatsappAttempt.findMany({
      where: {
        kind: "signup",
        stage: { in: signupStages },
        OR: [{ claimedAt: null }, { claimedAt: { lt: before } }],
      },
      select: { id: true, schoolId: true, claimId: true, stage: true },
    }),
  );
  for (const row of rows)
    if (await recover(queue, { schoolId, attemptId: row.id }))
      await failSignup(row, "provider_unavailable", "attempts_exhausted");
}

async function receiptReady(schoolId: string, paymentId: string | null) {
  const where = { paymentId: paymentId ?? "", kind: "original", renderStatus: "ready" } as const;
  return !!(await withSchool(schoolId, (tx) =>
    tx.receiptFile.findFirst({ where, select: { id: true } }),
  ));
}

async function recoverMessages({ queue, schoolId, at }: Scan) {
  const before = staleBefore(at);
  // The worker stopped after the marker, so nobody knows whether Meta accepted these.
  const lost = await withSchool(schoolId, (tx) =>
    tx.message.findMany({
      where: { status: "queued", dispatchStartedAt: { not: null }, claimedAt: { lt: before } },
      select: { id: true, claimId: true },
    }),
  );
  for (const row of lost) await abandonSend(schoolId, row);
  await pages(
    (cursor) =>
      withSchool(schoolId, (tx) =>
        tx.message.findMany({
          where: { AND: [unsent(at), { id: { gt: cursor }, sendAfter: { lt: before } }] },
          orderBy: { id: "asc" },
          take: pageSize,
          select: { id: true, claimId: true, relatedType: true, relatedId: true },
        }),
      ),
    async (row) => {
      // The receipt queue recovers a PDF that is still missing. This message follows it.
      if (row.relatedType === "m7_payment" && !(await receiptReady(schoolId, row.relatedId)))
        return;
      if (await recover(queue, { schoolId, messageId: row.id })) await failUnsent(schoolId, row);
    },
  );
}

/** Poll a new connection, and any account that the hourly schedule missed. */
async function checkDueAccounts({ queue, schoolId, driver, at }: Scan) {
  const due = await withSchool(schoolId, (tx) =>
    tx.whatsappAccount.findMany({
      where: { driver, status: { not: "disconnected" }, healthDueAt: { lte: at } },
      select: { id: true },
    }),
  );
  for (const { id } of due) await addWhatsapp(queue, { schoolId, accountId: id });
}

const scans = [recoverCallbacks, recoverAttempts, recoverMessages, checkDueAccounts];

/** Run every scan for every school. One failure doesn't stop the others. */
export async function sweepWhatsapp(queue: WhatsappQueue, driver: DriverName, at: Date) {
  let failed = false;
  await eachSchool(async (schoolId) => {
    for (const scan of scans)
      await scan({ queue, schoolId, driver, at }).catch(() => {
        failed = true;
      });
  });
  if (failed) throw Error("WhatsApp recovery incomplete");
}

const hourly = "whatsapp.hourly";
export async function registerHealth(queue: Queue) {
  // On the hour in UTC, which is 30 minutes past the hour IST.
  await queue.upsertJobScheduler(
    hourly,
    { pattern: "0 * * * *", tz: "UTC" },
    {
      name: hourly,
      data: {},
      opts: {
        attempts: 3,
        backoff: { type: "exponential", delay: 30000 },
        removeOnComplete: true,
        removeOnFail: false,
      },
    },
  );
}

/** Redis can lose the schedule while this worker is running. */
export async function restoreHealth(queue: Queue) {
  if (!(await queue.getJobScheduler(hourly))) await registerHealth(queue);
}

export async function scheduleHealth(queue: Pick<Queue, "add">, driver: DriverName) {
  await eachSchool(async (schoolId) => {
    const accounts = await withSchool(schoolId, (tx) =>
      tx.whatsappAccount.findMany({
        where: { driver, status: { not: "disconnected" } },
        select: { id: true },
      }),
    );
    for (const { id } of accounts) await addWhatsapp(queue, { schoolId, accountId: id });
  });
}
