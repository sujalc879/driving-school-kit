import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disconnectDatabase } from "@ds/db";
import { afterAll, expect, it, vi } from "vitest";
import { closePdfBrowser } from "./documents.js";
import { checks, count, Finding } from "./self-check.js";

afterAll(async () => {
  vi.unstubAllEnvs();
  await closePdfBrowser();
  await disconnectDatabase();
});

it("proves that a server can do its work and leaves nothing behind", async () => {
  const root = await mkdtemp(join(tmpdir(), "self-check-"));
  vi.stubEnv("STORAGE_LOCAL_DIR", root);
  try {
    for (const name of ["database", "redis", "storage", "documents"] as const)
      await expect(checks[name](), name).resolves.toBeUndefined();
    const left = await readdir(root, { recursive: true, withFileTypes: true });
    expect(left.filter((entry) => entry.isFile())).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  expect(Object.keys(await count())).toEqual(["schools", "students", "payments", "last payment"]);
  // The database of a developer has no encryption. A server without it must not pass.
  await expect(checks.encryption()).rejects.toThrow(Finding);
}, 20_000);

it("names what is wrong", async () => {
  vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
  await expect(checks.redis()).rejects.toThrow();
  vi.stubEnv("STORAGE_LOCAL_DIR", "/proc/nowhere");
  await expect(checks.storage()).rejects.toThrow();
  // The role that creates tables is not the one that the programs may use.
  vi.stubEnv(
    "TEST_DATABASE_URL",
    process.env.TEST_DATABASE_ROOT_URL?.replace(/\/postgres$/, "/driving_school_test") ?? "",
  );
  await disconnectDatabase();
  await expect(checks.database()).rejects.toThrow(Finding);
});
