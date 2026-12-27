import { reportJobSchema } from "@ds/shared/contract";
import { Queue, Worker } from "bullmq";
import { z } from "zod";
import { queueWarning, runJob } from "../run-job.js";
import { exportReport } from "./jobs.js";
import { sweepReports } from "./sweep.js";

export async function startReports() {
  const connection = { url: z.url().parse(process.env.REDIS_URL), connectTimeout: 2000 };
  const queue = new Queue("reports", {
    connection: { ...connection, commandTimeout: 5000, maxRetriesPerRequest: 1 },
  });
  const warn = queueWarning("reports");
  queue.on("error", warn);
  try {
    const worker = new Worker<unknown>(
      "reports",
      (job) =>
        runJob("reports", job, async (last) => {
          const data = reportJobSchema.parse(job.data);
          if (job.name !== "report.export" || job.id !== data.exportId) throw Error();
          await exportReport(data, undefined, last);
        }),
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
