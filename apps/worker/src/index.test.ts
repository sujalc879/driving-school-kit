import { expect, it, vi } from "vitest";
import { startHeartbeat } from "./heartbeat.js";
import { log } from "./log.js";

vi.mock("./heartbeat.js", () => ({ startHeartbeat: vi.fn() }));

it("exits on a startup failure and reports it without Redis credentials", async () => {
  const marker = "dummy-credential-for-this-test";
  const error = Object.assign(new Error(`Redis refused ${marker}`), {
    name: "ReplyError",
    command: { name: "auth", args: [marker] },
  });
  vi.mocked(startHeartbeat).mockRejectedValueOnce(error);
  const previousExitCode = process.exitCode;
  const report = vi.spyOn(log, "error");
  const flush = vi.spyOn(log, "flush");
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await import("./index.js");
    expect(process.exitCode).toBe(1);
    expect(report.mock.calls).toEqual([["start_failed", {}, error]]);
    expect(flush).toHaveBeenCalledOnce();
    expect(JSON.stringify(output.mock.calls)).not.toContain(marker);
  } finally {
    process.exitCode = previousExitCode;
    process.removeAllListeners("uncaughtException");
    vi.restoreAllMocks();
  }
});
