import { disconnectDatabase } from "@ds/db";
import { monitor, reportCrashes } from "@ds/integrations/monitoring";
import { setting } from "@ds/shared/settings";
import { z } from "zod";
import { bullJobs } from "./modules/admin/jobs/reader.js";
import { watchQueues } from "./queue-watch.js";
import { buildApp } from "./server.js";

const log = monitor("api");
reportCrashes(log);

const port = setting("API_PORT", z.coerce.number().int().min(1).max(65_535).default(4000));
const jobs = bullJobs();
const app = buildApp({ monitor: log, jobs });
const unwatch = watchQueues(jobs, log);

let stopping = false;
/** Finish the open requests, then let go of the database so that the program can end. */
async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  unwatch();
  await app.close();
  await disconnectDatabase();
  log.info("stopped");
  await log.flush();
  process.exitCode = code;
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));

try {
  await app.listen({ host: "0.0.0.0", port });
  log.info("started");
} catch (error) {
  log.error("start_failed", {}, error);
  await stop(1);
}
