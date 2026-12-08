import { expect, it } from "vitest";
import { createDatabaseHealthProbe } from "./health.js";

it("releases the health probe's pool on shutdown", async () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required");
  const probe = createDatabaseHealthProbe(databaseUrl);
  try {
    await probe.check();
  } finally {
    await probe.close();
  }
  await expect(probe.check()).rejects.toThrow(/pool.*end/i);
});
