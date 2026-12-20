import { randomUUID } from "node:crypto";
import { withPlatform, withSchool } from "@ds/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "../server.js";

const app = buildApp();
const schoolId = randomUUID();
const userId = randomUUID();
const sessionId = randomUUID();
let token: string;
let handled = 0;

beforeAll(async () => {
  await withPlatform((tx) =>
    tx.school.create({
      data: { id: schoolId, name: "Guard fixture", receiptPrefix: "TEST", planStatus: "expired" },
    }),
  );
  await withSchool(schoolId, async (tx) => {
    await tx.user.create({
      data: {
        id: userId,
        schoolId,
        name: "Test Owner",
        role: "owner",
        email: `${userId}@example.test`,
        passwordHash: "unusable",
      },
    });
    await tx.authSession.create({
      data: {
        id: sessionId,
        schoolId,
        userId,
        platform: "android",
        refreshHash: randomUUID(),
        expiresAt: new Date("2099-01-01T00:00:00Z"),
      },
    });
  });
  token = await app.authCrypto.access({
    schoolId,
    userId,
    sessionId,
    platform: "android",
    role: "owner",
  });
  app.route({
    method: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    url: "/v1/owner/write-guard-test",
    config: { roles: ["owner"] },
    handler: async () => {
      handled++;
      return { ok: true };
    },
  });
  app.post(
    "/v1/owner/export-test",
    { config: { roles: ["owner"], allowReadOnlyExport: true } },
    async (req) => req.withSchool(async (tx) => ({ visible: await tx.school.count() })),
  );
  app.post("/v1/owner/undeclared-test", async () => ({ ok: true }));
});
afterAll(async () => {
  await app.close();
  await withSchool(schoolId, async (tx) => {
    await tx.authSession.deleteMany({ where: { userId } });
    await tx.user.deleteMany({ where: { id: userId } });
    await tx.school.deleteMany({ where: { id: schoolId } });
  });
});

it("blocks every business mutation before its handler while preserving authorized reads and exports", async () => {
  const headers = { "x-app-version": "0.2.0", authorization: `Bearer ${token}` };
  for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
    const r = await app.inject({ method, url: "/v1/owner/write-guard-test", headers });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("SCHOOL_READ_ONLY");
  }
  expect(handled).toBe(0);
  expect((await app.inject({ url: "/v1/owner/write-guard-test", headers })).statusCode).toBe(200);
  expect(
    (await app.inject({ method: "POST", url: "/v1/owner/export-test", headers })).json(),
  ).toEqual({ visible: 1 });
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/v1/owner/export-test",
        headers: { "x-app-version": "0.2.0" },
      })
    ).statusCode,
  ).toBe(401);
  expect(
    (await app.inject({ method: "POST", url: "/v1/owner/undeclared-test", headers })).statusCode,
  ).toBe(403);
});

it("returns 426 before authentication and permits the web preflight for a name change", async () => {
  for (const headers of [{}, { "x-app-version": "0.invalid" }]) {
    const r = await app.inject({ method: "GET", url: "/v1/owner/school-profile", headers });
    expect(r.statusCode).toBe(426);
    expect(r.json().error.code).toBe("APP_UPDATE_REQUIRED");
  }
  const r = await app.inject({
    method: "OPTIONS",
    url: "/v1/owner/school-profile",
    headers: {
      origin: "http://localhost:8081",
      "access-control-request-method": "PATCH",
      "access-control-request-headers": "Authorization,X-App-Version,Content-Type",
    },
  });
  expect(r.statusCode).toBe(204);
  expect(r.headers["access-control-allow-methods"]).toContain("PATCH");
  expect(r.headers["access-control-allow-credentials"]).toBe("true");
});
