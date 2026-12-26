import { randomUUID } from "node:crypto";
import { withPlatform } from "@ds/db";
import { setTestNow } from "@ds/shared/time";
import { afterAll, beforeAll } from "vitest";
import { buildApp } from "../../server.js";
import { startSession } from "../auth/session.js";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** An app with one signed-in admin. Every file has its own, because files share a database. */
export function adminFixture(options?: Parameters<typeof buildApp>[0]) {
  const app = buildApp(options);
  const admin = { id: "", token: "" };
  /** Another company admin, or the same one on another browser. */
  async function signIn(userId?: string) {
    return withPlatform(async (tx) => {
      const user = userId
        ? await tx.user.findUniqueOrThrow({ where: { id: userId } })
        : await tx.user.create({
            data: {
              role: "admin",
              name: "Test Support",
              email: `admin-${randomUUID()}@example.test`,
              passwordHash: randomUUID(),
            },
          });
      const session = await startSession(tx, app.authCrypto, user, "web");
      return { id: user.id, token: session.accessToken, refreshToken: session.refreshToken };
    });
  }
  beforeAll(async () => {
    setTestNow("2027-01-04T06:00:00+05:30");
    Object.assign(admin, await signIn());
  });
  afterAll(async () => {
    setTestNow(null);
    await app.close();
  });
  const call = (method: Method, path: string, payload?: object, bearer = admin.token) =>
    app.inject({
      method,
      url: `/v1/admin/${path}`,
      headers: { "x-app-version": "0.2.0", authorization: `Bearer ${bearer}` },
      payload,
    });
  return { app, admin, call, signIn };
}
