import { afterEach, expect, it, vi } from "vitest";
import { now, setTestNow, today } from "./time.js";

afterEach(() => {
  vi.unstubAllEnvs();
  setTestNow(null);
  vi.useRealTimers();
});

it("uses the next Kolkata date at 18:30 UTC", () => {
  setTestNow("2026-12-07T18:29:59Z");
  expect(today()).toBe("2026-12-07");
  setTestNow("2026-12-07T18:30:00Z");
  expect(today()).toBe("2026-12-08");
});

it("reads an offset-qualified development override", () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("CLOCK_OVERRIDE", "2026-12-08T00:00:00+05:30");
  expect(now().toISOString()).toBe("2026-12-07T18:30:00.000Z");
});

it("rejects an invalid development override", () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("CLOCK_OVERRIDE", "2026-12-08T07:00:00");
  expect(() => now()).toThrow("CLOCK_OVERRIDE");
});

it("uses real time for a blank override and ignores production overrides", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("CLOCK_OVERRIDE", "");
  expect(today()).toBe("2026-12-01");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CLOCK_OVERRIDE", "invalid");
  expect(today()).toBe("2026-12-01");
  expect(() => setTestNow("2026-12-08T00:00:00Z")).toThrow();
});

it("restores the system clock when the injected time is cleared", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  setTestNow("2026-12-08T07:00:00+05:30");
  setTestNow(null);
  expect(today()).toBe("2026-12-01");
});
