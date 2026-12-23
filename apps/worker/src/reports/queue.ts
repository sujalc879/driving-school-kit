import { reportJobSchema } from "@ds/shared/contract";
import { Queue, Worker } from "bullmq";
import { z } from "zod";
import { exportReport } from "./jobs.js";
import { sweepReports } from "./sweep.js";

export async function startReports() {
  const connection = { url: z.url().parse(process.env.REDIS_URL), connectTimeout: 2000 };
  const queue = new Queue("reports", {
    connection: { ...connection, commandTimeout: 5000, maxRetriesPerRequest: 1 },
  });
  const warn = () => console.error("Report queue unavailable");
  queue.on("error", warn);
  try {
    const worker = new Worker<unknown>(
      "reports",
      async (job) => {
        try {
          const data = reportJobSchema.parse(job.data);
          if (job.name !== "report.export" || job.id !== data.exportId) throw Error();
          await exportReport(data, undefined, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
        } catch {
          throw Error("Report job failed");
        }
      },
      { connection },
    );
    worker.on("error", warn);
    return {
      sweep: (at: Date) => sweepReports(queue, at),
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
