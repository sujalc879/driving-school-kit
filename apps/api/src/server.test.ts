import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { fromCaddy } from "./plugins/proxy.js";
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

/** The API as it runs behind Caddy. */
function productionApp(changed: Record<string, string> = {}) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL ?? "");
  vi.stubEnv("DATABASE_ADMIN_URL", process.env.TEST_DATABASE_ADMIN_URL ?? "");
  vi.stubEnv("APP_URL", "https://app.example.test");
  vi.stubEnv("STORAGE_DRIVER", "local");
  vi.stubEnv("STORAGE_LOCAL_DIR", "/nowhere");
  vi.stubEnv("WHATSAPP_DRIVER", "fake");
  for (const [name, value] of Object.entries(changed)) vi.stubEnv(name, value);
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), flush: async () => {} };
  return buildApp({ monitor: quiet, publish: async () => {} });
}

it("counts sign-in tries per visitor", async () => {
  const run = randomUUID();
  const attempt = (app: ReturnType<typeof buildApp>, login: string, forwarded: string) =>
    app.inject({
      method: "POST",
      url: "/v1/auth/login",
      headers: { "x-app-version": "0.2.0", "x-forwarded-for": forwarded },
      payload: { login: `${login}-${run}@example.test`, password: "wrong", platform: "android" },
    });
  /** Addresses of their own, so that a second run within 15 minutes starts at zero. */
  const [one, two] = [0, 4].map((i) => `2001:db8:${run.slice(i, i + 4)}::1`) as [string, string];
  const app = productionApp();
  try {
    for (let i = 0; i < 5; i++) expect((await attempt(app, "a", one)).statusCode).toBe(401);
    expect((await attempt(app, "a", one)).statusCode).toBe(429);
    // Somebody else's mistakes don't lock this person out.
    expect((await attempt(app, "a", two)).statusCode).toBe(401);
    // Caddy adds the real address last. What a visitor claims before it doesn't count.
    expect((await attempt(app, "a", `${two}, ${one}`)).statusCode).toBe(429);

    // One visitor can't walk through many logins either. Seven of 100 tries are used up.
    for (let i = 0; i < 92; i += 23)
      await Promise.all(Array.from({ length: 23 }, (_, n) => attempt(app, `b${i + n}`, one)));
    expect((await attempt(app, "c", one)).statusCode).toBe(401);
    const stopped = await attempt(app, "d", one);
    expect(stopped.statusCode).toBe(429);
    expect(Number(stopped.headers["retry-after"])).toBeGreaterThan(0);
    expect((await attempt(app, "e", two)).statusCode).toBe(401);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
  }

  // Only a neighbour in our own network may name the visitor, and only one step back.
  for (const address of ["172.18.0.3", "::ffff:172.18.0.3", "10.0.0.7", "192.168.1.2", "::1"])
    expect([fromCaddy(address, 0), fromCaddy(address, 1)], address).toEqual([true, false]);
  for (const address of ["203.0.113.9", "::ffff:203.0.113.9", "2001:db8::1", "172.32.0.1"])
    expect(fromCaddy(address, 0), address).toBe(false);

  // Without a proxy in front, nobody may choose an address.
  const direct = buildApp();
  try {
    direct.get("/address", async (request) => ({ ip: request.ip }));
    const headers = { "x-forwarded-for": "192.0.2.9" };
    expect((await direct.inject({ url: "/address", headers })).json()).toEqual({ ip: "127.0.0.1" });
  } finally {
    await direct.close();
  }
}, 30_000);

it("refuses to start in production with a missing or unsafe setting", () => {
  try {
    for (const [name, value] of [
      ["APP_URL", ""],
      ["APP_URL", "http://app.example.test"],
      ["DATABASE_URL", ""],
      ["REDIS_URL", "localhost"],
      ["STORAGE_DRIVER", ""],
      ["JWT_ACCESS_SECRET", "short"],
      ["REFRESH_TOKEN_PEPPER", ""],
      ["DATA_ENCRYPTION_KEY", "c2hvcnQ="],
      ["MIN_APP_VERSION", "latest"],
    ] as const) {
      vi.unstubAllEnvs();
      // The name of the setting reaches the log as the error's code. Its value never does.
      expect(() => productionApp({ [name]: value }), name).toThrow(
        expect.objectContaining({ code: name, message: `Check the setting ${name}` }),
      );
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it("tells browsers not to show, guess or embed an answer", async () => {
  const app = buildApp();
  try {
    for (const url of ["/health", "/v1/missing", "/v1/owner/settings"]) {
      const { headers } = await app.inject({ url });
      expect(headers, url).toMatchObject({
        "cache-control": "private, no-store",
        "content-security-policy": "default-src 'none';frame-ancestors 'none'",
        "strict-transport-security": "max-age=31536000",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
      });
      expect(headers["x-powered-by"]).toBeUndefined();
    }
  } finally {
    await app.close();
  }
});
