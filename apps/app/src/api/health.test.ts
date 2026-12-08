import { afterEach, expect, it, vi } from "vitest";
import { healthLabel, readHealth } from "./health";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("reads the configured API and accepts its health contract", async () => {
  vi.stubEnv("EXPO_PUBLIC_API_URL", "http://api.example.test:4000");
  const request = vi.fn().mockResolvedValue(Response.json({ status: "ok" }));
  vi.stubGlobal("fetch", request);
  const { signal } = new AbortController();

  await expect(readHealth(signal)).resolves.toEqual({ status: "ok" });
  expect(request).toHaveBeenCalledWith("http://api.example.test:4000/health", { signal });
  expect(healthLabel.success).toBe("API: ok");
});

it("shows unavailable for a failed or malformed health response", async () => {
  vi.stubEnv("EXPO_PUBLIC_API_URL", "http://api.example.test:4000");
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ status: "ok" }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ status: "ok" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ status: "broken" }))
    .mockRejectedValueOnce(new TypeError("Network request failed"));
  vi.stubGlobal("fetch", request);

  await expect(readHealth()).rejects.toThrow();
  await expect(readHealth()).rejects.toThrow();
  await expect(readHealth()).rejects.toThrow();
  await expect(readHealth()).rejects.toThrow();
  expect(healthLabel.error).toBe("API: unavailable");
});
