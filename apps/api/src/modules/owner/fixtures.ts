import { randomInt, randomUUID } from "node:crypto";
import { findUserForLogin, withSchool } from "@ds/db";
import { setTestNow } from "@ds/shared/time";
import { afterAll, beforeAll } from "vitest";
import { buildApp } from "../../server.js";
import { startSession } from "../auth/session.js";

export async function trainerPhone() {
  for (let i = 0; i < 20; i++) {
    const phone = `+9199999${randomInt(30000, 89999)}`;
    if (!(await findUserForLogin(phone))) return phone;
  }
  throw new Error("No free fixture phone");
}
export function fixture(options?: Parameters<typeof buildApp>[0]) {
  const app = buildApp(options);
  const schoolId = randomUUID();
  let token = "";
  beforeAll(async () => {
    setTestNow("2027-01-04T06:00:00+05:30");
    token = await withSchool(schoolId, async (tx) => {
      await tx.school.create({ data: { id: schoolId, name: schoolId, receiptPrefix: "M3" } });
      const owner = await tx.user.create({
        data: {
          schoolId,
          name: "Owner",
          email: `${randomUUID()}@example.test`,
          role: "owner",
          passwordHash: randomUUID(),
        },
      });
      return (await startSession(tx, app.authCrypto, owner, "android")).accessToken;
    });
  });
  afterAll(async () => {
    setTestNow(null);
    await app.close();
  });
  function call(
    method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
    path: string,
    payload?: object,
    bearer = token,
  ) {
    return app.inject({
      method,
      url: `/v1/owner/${path}`,
      headers: { "x-app-version": "0.2.0", authorization: `Bearer ${bearer}` },
      payload,
    });
  }
  return { app, schoolId, call };
}
