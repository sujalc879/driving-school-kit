// Prove that this server can do its work, with the settings and rights of the worker: check
import { disconnectDatabase } from "@ds/db";
import { closePdfBrowser } from "../documents.js";
import { log } from "../log.js";
import { checks, Finding } from "../self-check.js";

for (const [name, check] of Object.entries(checks)) {
  try {
    await check();
    console.log(`ok      ${name}`);
  } catch (error) {
    log.error("check_failed", { job: name }, error);
    console.log(`FAILED  ${name}${error instanceof Finding ? `: ${error.message}` : ""}`);
    process.exitCode = 1;
  }
}
await closePdfBrowser();
await disconnectDatabase();
