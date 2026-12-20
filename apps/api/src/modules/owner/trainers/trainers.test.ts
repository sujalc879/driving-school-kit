import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import { trainerSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { expect, it } from "vitest";
import { startSession } from "../../auth/session.js";
import { fixture, trainerPhone } from "../fixtures.js";

const a = fixture(),
  b = fixture();
it("revokes trainer access and invalidates old tickets on reset", async () => {
  const phone = await trainerPhone(),
    temporaryPassword = randomUUID();
  const input = { name: "Suresh", phone, temporaryPassword };
  const trainer = trainerSchema.parse((await a.call("POST", "trainers", input)).json());
  expect((await a.call("POST", "trainers", { ...input, phone: phone.slice(3) })).statusCode).toBe(
    409,
  );
  const path = `trainers/${trainer.id}`;
  const reset = { temporaryPassword: randomUUID() };
  expect((await b.call("PATCH", path, { name: "Foreign" })).statusCode).toBe(404);
  expect((await b.call("POST", `${path}/reset-password`, reset)).statusCode).toBe(404);
  expect((await b.call("POST", `${path}/deactivate`, {})).statusCode).toBe(404);
  expect((await b.call("GET", "trainers")).json().items).toEqual([]);
  expect((await a.call("PATCH", path, { name: "Updated" })).json().name).toBe("Updated");
  const auth = (name: string, payload: object) =>
    a.app.inject({
      method: "POST",
      url: `/v1/auth/${name}`,
      headers: { "x-app-version": "0.2.0" },
      payload,
    });
  const first = await auth("login", {
    login: phone,
    password: temporaryPassword,
    platform: "android",
  });
  expect(first.json().next).toBe("change_password");
  const old = await withSchool(a.schoolId, async (tx) =>
    startSession(
      tx,
      a.app.authCrypto,
      await tx.user.findUniqueOrThrow({ where: { id: trainer.id } }),
      "android",
    ),
  );
  expect((await a.call("POST", `${path}/reset-password`, reset)).statusCode).toBe(204);
  expect((await auth("refresh", { refreshToken: old.refreshToken })).statusCode).toBe(401);
  expect(
    (await auth("change-password", { ticket: first.json().ticket, newPassword: randomUUID() }))
      .statusCode,
  ).toBe(401);
  const login = await auth("login", {
    login: phone,
    password: reset.temporaryPassword,
    platform: "android",
  });
  expect(login.json().next).toBe("change_password");
  const changed = await auth("change-password", {
    ticket: login.json().ticket,
    newPassword: randomUUID(),
  });
  expect(changed.statusCode).toBe(200);
  const second = await withSchool(a.schoolId, async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: trainer.id } });
    const session = await startSession(tx, a.app.authCrypto, user, "ios");
    await tx.deviceToken.create({
      data: {
        schoolId: a.schoolId,
        userId: user.id,
        platform: "ios",
        expoPushToken: randomUUID(),
        appVersion: "0.2.0",
        lastSeenAt: now(),
      },
    });
    return session;
  });
  expect((await a.call("POST", `${path}/deactivate`, {})).statusCode).toBe(204);
  expect((await auth("refresh", { refreshToken: second.refreshToken })).statusCode).toBe(401);
  await withSchool(a.schoolId, async (tx) => {
    expect(await tx.deviceToken.count({ where: { userId: trainer.id } })).toBe(0);
    expect(await tx.authSession.count({ where: { userId: trainer.id, revokedAt: null } })).toBe(0);
  });
  expect((await auth("refresh", { refreshToken: changed.json().refreshToken })).statusCode).toBe(
    401,
  );
});
