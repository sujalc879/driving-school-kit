import { defineConfig } from "@playwright/test";

/** Runs against the production images: "pnpm rehearsal up" first, then "pnpm e2e". */
export default defineConfig({
  testDir: ".",
  outputDir: "../test-results",
  // One story with one database. A second try would hide a real problem.
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: "https://app.ds.localhost",
    // The rehearsal makes its own certificate.
    ignoreHTTPSErrors: true,
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
  },
});
