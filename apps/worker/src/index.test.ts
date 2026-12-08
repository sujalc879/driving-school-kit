import { expect, it, vi } from "vitest";
import { startHeartbeat } from "./heartbeat.js";

vi.mock("./heartbeat.js", () => ({ startHeartbeat: vi.fn() }));

it("exits on a startup failure without logging Redis credentials", async () => {
  const marker = "dummy-credential-for-this-test";
  const error = Object.assign(new Error("Redis authentication failed"), {
    command: { name: "auth", args: [marker] },
  });
  vi.mocked(startHeartbeat).mockRejectedValueOnce(error);
  const previousExitCode = process.exitCode;
  const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await import("./index.js");
    expect(process.exitCode).toBe(1);
    expect(diagnostic.mock.calls).toEqual([["Could not start the heartbeat worker"]]);
  } finally {
    process.exitCode = previousExitCode;
    diagnostic.mockRestore();
  }
});
