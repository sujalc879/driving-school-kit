// Prove that this server can do its work, with the settings and rights of the worker:
//   check
// Or show how much the database holds, to compare a restored backup with the real one:
//   check count
import { disconnectDatabase } from "@ds/db";
import { closePdfBrowser } from "../documents.js";
import { log } from "../log.js";
import { checks, count, Finding } from "../self-check.js";

/** Run one step, and carry on with the next one if it fails. */
async function step(name: string, work: () => Promise<unknown>) {
  try {
    await work();
    return true;
  } catch (error) {
    log.error("check_failed", { job: name }, error);
    console.log(`FAILED  ${name}${error instanceof Finding ? `: ${error.message}` : ""}`);
    process.exitCode = 1;
    return false;
  }
}

if (process.argv[2] === "count")
  await step("count", async () => {
    for (const [name, value] of Object.entries(await count()))
      console.log(`${name.padEnd(16)}${value}`);
  });
else
  for (const [name, check] of Object.entries(checks))
    if (await step(name, check)) console.log(`ok      ${name}`);
await closePdfBrowser();
await disconnectDatabase();
