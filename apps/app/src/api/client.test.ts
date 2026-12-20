import { afterEach, expect, it, vi } from "vitest";
import { createApi } from "./client";

afterEach(() => vi.unstubAllGlobals());
it("uses browser cookies only for web and always sends the app version", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  for (const platform of ["web", "android", "ios"] as const) {
    const request = createApi(platform, "https://api.example.test", "0.2.0");
    await request("/v1/auth/login", { method: "POST", body: { platform } });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://api.example.test/v1/auth/login",
      expect.objectContaining({
        credentials: platform === "web" ? "include" : "omit",
        headers: { "Content-Type": "application/json", "X-App-Version": "0.2.0" },
      }),
    );
  }
});
it("keeps the server's rate-limit message", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { error: { code: "TOO_MANY_ATTEMPTS", message: "Too many attempts", details: {} } },
        { status: 429 },
      ),
    ),
  );
  await expect(
    createApi(
      "web",
      "https://api.example.test",
      "0.2.0",
    )("/v1/auth/login", { method: "POST", body: {} }),
  ).rejects.toMatchObject({ status: 429, message: "Too many attempts" });
});
