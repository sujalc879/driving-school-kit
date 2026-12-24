import { expect, it, vi } from "vitest";
import { buildApp } from "./server.js";

it("returns the standard 404 error for an unknown route", async () => {
  const app = buildApp();
  try {
    const response = await app.inject({ method: "GET", url: "/v1/missing" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Route not found", details: {} },
    });
  } finally {
    await app.close();
  }
});

it("enforces the configured minimum before login and keeps health public", async () => {
  vi.stubEnv("MIN_APP_VERSION", "0.10.0");
  const app = buildApp();
  try {
    const request = (version: string) =>
      app.inject({
        method: "GET",
        url: "/v1/owner/school-profile",
        headers: { "x-app-version": version },
      });
    const outdated = await request("0.9.99");
    expect(outdated.statusCode).toBe(426);
    expect(outdated.json().error.message).toBe("Please update");
    expect((await request("0.10.0")).statusCode).toBe(401);
    expect((await request("1.0.0")).statusCode).toBe(401);
    expect((await app.inject({ url: "/health" })).statusCode).toBe(200);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }
});

it("does not let another route borrow the webhook exemption", async () => {
  const app = buildApp();
  app.post("/v1/owner/borrowed", { config: { signedWebhook: true } }, async () => ({ ok: true }));
  try {
    const send = (headers?: Record<string, string>) =>
      app.inject({ method: "POST", url: "/v1/owner/borrowed", headers });
    expect((await send()).statusCode).toBe(426);
    expect((await send({ "x-app-version": "0.2.0" })).statusCode).toBe(403);
    // Without a configured secret or token, every callback is refused.
    const url = "/v1/webhooks/whatsapp";
    expect((await app.inject({ method: "POST", url, payload: {} })).statusCode).toBe(401);
    const query = "hub.mode=subscribe&hub.verify_token=&hub.challenge=1";
    expect((await app.inject({ url: `${url}?${query}` })).statusCode).toBe(403);
  } finally {
    await app.close();
  }
});
