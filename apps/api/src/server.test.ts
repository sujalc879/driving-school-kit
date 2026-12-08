import { expect, it } from "vitest";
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
