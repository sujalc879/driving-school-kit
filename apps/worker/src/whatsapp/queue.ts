import { type WhatsappDriver, whatsappDriver } from "@ds/integrations/whatsapp";
import { whatsappDestination } from "@ds/shared";
import { type WaJob, waJobSchema } from "@ds/shared/contract";
import { DelayedError, Queue, Worker } from "bullmq";
import { z } from "zod";
import { connectSchool } from "./connect.js";
import { checkHealth } from "./health.js";
import { processCallback } from "./inbound.js";
import { Deferred, sendMessage } from "./send.js";
import {
  addWhatsapp,
  registerHealth,
  restoreHealth,
  scheduleHealth,
  sweepWhatsapp,
} from "./sweep.js";

/** Run one job. Return the jobs that its committed changes need next. */
export async function processWhatsapp(
  job: WaJob,
  driver: WhatsappDriver,
  finalAttempt: boolean,
): Promise<WaJob[]> {
  if ("callbackId" in job) return processCallback(job, finalAttempt);
  if ("attemptId" in job) return connectSchool(job, driver, finalAttempt);
  if ("messageId" in job) await sendMessage(job, driver, finalAttempt);
  else await checkHealth(job, driver, finalAttempt);
  return [];
}

export async function startWhatsapp(driver = whatsappDriver()) {
  const connection = { url: z.url().parse(process.env.REDIS_URL), connectTimeout: 2000 };
  const queue = new Queue("whatsapp", {
    connection: { ...connection, commandTimeout: 5000, maxRetriesPerRequest: 1 },
  });
  const warn = () => console.error("WhatsApp queue unavailable");
  queue.on("error", warn);
  try {
    await registerHealth(queue);
    const worker = new Worker<unknown>(
      "whatsapp",
      async (job, token) => {
        try {
          if (job.name === "whatsapp.hourly") {
            z.strictObject({}).parse(job.data);
            return await scheduleHealth(queue, driver.name);
          }
          const data = waJobSchema.parse(job.data);
          const { task, jobId } = whatsappDestination(data);
          if (job.name !== task || job.id !== jobId) throw Error();
          const next = await processWhatsapp(
            data,
            driver,
            job.attemptsMade + 1 >= (job.opts.attempts ?? 1),
          );
          // The rows are committed. The sweeper adds any job that Redis refuses.
          await Promise.all(next.map((item) => addWhatsapp(queue, item))).catch(warn);
        } catch (error) {
          if (error instanceof Deferred) {
            await job.moveToDelayed(+error.until, token);
            throw new DelayedError();
          }
          // Provider and payload details stay out of Redis.
          throw Error("WhatsApp job failed");
        }
      },
      // One slow answer from Meta must not hold up other schools.
      { connection, concurrency: 5 },
    );
    worker.on("error", warn);
    return {
      add: (job: WaJob) => addWhatsapp(queue, job),
      async sweep(at: Date) {
        await restoreHealth(queue);
        await sweepWhatsapp(queue, driver.name, at);
      },
      async close() {
        await worker.close();
        await queue.close();
      },
    };
  } catch (error) {
    await queue.close();
    throw error;
  }
}
