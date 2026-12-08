import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../server.js";

const unavailable = {
  error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable", details: {} },
};

describe("GET /health", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  async function requestHealth() {
    const app = buildApp();
    try {
      return await app.inject({ method: "GET", url: "/health" });
    } finally {
      await app.close();
    }
  }

  it("returns 200 when PostgreSQL and Redis respond", async () => {
    const response = await requestHealth();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("returns 503 when PostgreSQL is unavailable", async () => {
    vi.stubEnv("TEST_DATABASE_URL", "postgres://app_user@127.0.0.1:1/driving_school_test");
    const response = await requestHealth();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(unavailable);
  });

  it("returns 503 when Redis is unavailable", async () => {
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    const response = await requestHealth();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual(unavailable);
  });
});
