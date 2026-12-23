import { disconnectDatabase } from "@ds/db";
import { closePdfBrowser } from "./documents.js";
import { startHeartbeat } from "./heartbeat.js";
import { startReceipts } from "./receipts/queue.js";
import { startReports } from "./reports/queue.js";
import { startSchedule } from "./schedule.js";

async function main() {
  const { queue, worker } = await startHeartbeat();
  const closeSchedule = await startSchedule().catch(async (error) => {
    await worker.close();
    await queue.close();
    throw error;
  });

  const reports = await startReports().catch(async (error) => {
    await Promise.all([worker.close(), queue.close(), closeSchedule()]);
    await disconnectDatabase();
    throw error;
  });
  const closeReceipts = await startReceipts(reports.sweep).catch(async (error) => {
    await reports.close();
    await closePdfBrowser();
    await Promise.all([worker.close(), queue.close(), closeSchedule()]);
    await disconnectDatabase();
    throw error;
  });

  async function shutdown() {
    // Redis can disappear while BullMQ is acknowledging the last job.
    const deadline = setTimeout(() => {
      console.error("Heartbeat worker shutdown timed out");
      process.exit(1);
    }, 10_000).unref();
    try {
      await Promise.all([worker.close(), queue.close(), closeSchedule(), closeReceipts()]);
      await reports.close();
      await closePdfBrowser();
      await disconnectDatabase();
      clearTimeout(deadline);
    } catch {
      console.error("Could not close the heartbeat worker");
      process.exitCode = 1;
    }
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

try {
  await main();
} catch {
  // Redis errors can carry authentication command arguments.
  console.error("Could not start the heartbeat worker");
  process.exitCode = 1;
}
