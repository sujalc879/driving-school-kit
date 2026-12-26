import { disconnectDatabase } from "@ds/db";
import { closePdfBrowser } from "./documents.js";
import { startHeartbeat } from "./heartbeat.js";
import { startPush } from "./push/queue.js";
import { startReceipts } from "./receipts/queue.js";
import { startReports } from "./reports/queue.js";
import { startSchedule } from "./schedule.js";
import { startWhatsapp } from "./whatsapp/queue.js";

type Stop = () => Promise<unknown>;

async function main() {
  const consumers: Stop[] = [];
  const swept: Stop[] = [];
  async function close() {
    await Promise.all(consumers.map((stop) => stop()));
    // The outbox scan in the receipt consumer uses these queues until it stops.
    await Promise.all(swept.map((stop) => stop()));
    await closePdfBrowser();
    await disconnectDatabase();
  }
  try {
    const { queue, worker } = await startHeartbeat();
    consumers.push(async () => {
      await worker.close();
      await queue.close();
    });
    consumers.push(await startSchedule());
    consumers.push(await startPush());
    const reports = await startReports();
    swept.push(reports.close);
    const whatsapp = await startWhatsapp();
    swept.push(whatsapp.close);
    consumers.push(await startReceipts([reports.sweep, whatsapp.sweep], whatsapp.add));
  } catch (error) {
    await close();
    throw error;
  }

  async function shutdown() {
    // Redis can disappear while BullMQ is acknowledging the last job.
    const deadline = setTimeout(() => {
      console.error("Heartbeat worker shutdown timed out");
      process.exit(1);
    }, 10_000).unref();
    try {
      await close();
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
