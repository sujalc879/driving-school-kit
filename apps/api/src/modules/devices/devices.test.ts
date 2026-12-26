import { randomUUID } from "node:crypto";
import { type Tx, withSchool } from "@ds/db";
import type { Platform, Role } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { expect, it } from "vitest";
import { startSession } from "../auth/session.js";
import { fixture, trainerPhone } from "../owner/fixtures.js";

const one = fixture();
const two = fixture();
const { app } = one;
type School = typeof one;

async function signIn({ schoolId }: School, role: Role, platform: Platform = "android") {
  const phoneE164 = await trainerPhone();
  return withSchool(schoolId, async (tx) => {
    const user =
      role === "owner"
        ? await tx.user.findFirstOrThrow({ where: { role: "owner" } })
        : await tx.user.create({
            data: { schoolId, role, name: "Suresh", phoneE164, passwordHash: randomUUID() },
          });
    const { accessToken, refreshToken } = await startSession(tx, app.authCrypto, user, platform);
    const id = await app.authCrypto.readAccess(accessToken);
    if (!id) throw Error("Missing session");
    return { token: accessToken, refreshToken, userId: user.id, sessionId: id.sessionId };
  });
}
const headers = (token?: string, version = "0.2.0") => ({
  "x-app-version": version,
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});
const call = (method: "POST" | "DELETE", token?: string, payload?: object, url = "/v1/devices") =>
  app.inject({ method, url, headers: headers(token), payload });
const expoPushToken = () => `ExponentPushToken[${randomUUID()}]`;
async function register(token: string, phone: string) {
  const response = await call("POST", token, { expoPushToken: phone });
  expect(response.statusCode).toBe(204);
  // The answer is the same whether or not someone else had this phone.
  expect(response.body).toBe("");
}
const rows = ({ schoolId }: School) => withSchool(schoolId, (tx: Tx) => tx.deviceToken.findMany());
/** Who has which phone. The test clock stands still, so rows have no order of their own. */
const phones = async (school: School) =>
  Object.fromEntries((await rows(school)).map((r) => [r.expoPushToken, r.userId]));

it("hands a phone to its current user only", async () => {
  const owner = await signIn(one, "owner");
  const phone = expoPushToken();
  await register(owner.token, phone);
  const [first] = await rows(one);
  expect(first).toMatchObject({
    schoolId: one.schoolId,
    userId: owner.userId,
    sessionId: owner.sessionId,
    platform: "android",
    appVersion: "0.2.0",
    expoPushToken: phone,
    lastSeenAt: now(),
  });

  // The app registers at every start. Expo can also give the same phone a new token.
  setTestNow("2027-01-04T06:10:00+05:30");
  await Promise.all([register(owner.token, phone), register(owner.token, phone)]);
  expect(await rows(one)).toEqual([{ ...first, lastSeenAt: now() }]);
  const renewed = expoPushToken();
  await register(owner.token, renewed);
  expect(await rows(one)).toMatchObject([{ expoPushToken: renewed, sessionId: owner.sessionId }]);

  // A second phone of the same owner keeps its own row.
  const tablet = await signIn(one, "owner", "ios");
  const second = expoPushToken();
  await register(tablet.token, second);
  const both = { [renewed]: owner.userId, [second]: owner.userId };
  expect(await phones(one)).toEqual(both);
  // Turning notifications off touches this phone only, and twice is fine.
  for (let i = 0; i < 2; i++) expect((await call("DELETE", tablet.token)).statusCode).toBe(204);
  expect(await phones(one)).toEqual({ [renewed]: owner.userId });
  await register(tablet.token, second);
  expect(await phones(one)).toEqual(both);

  // A trainer signs in on the owner's old phone, then someone from another school does.
  const trainer = await signIn(one, "trainer");
  await register(trainer.token, renewed);
  expect(await phones(one)).toEqual({ [second]: owner.userId, [renewed]: trainer.userId });
  const foreign = await signIn(two, "trainer");
  await register(foreign.token, renewed);
  expect(await phones(one)).toEqual({ [second]: owner.userId });
  expect(await phones(two)).toEqual({ [renewed]: foreign.userId });

  // The trainer still has a session here, but no longer this phone.
  expect((await call("DELETE", trainer.token)).statusCode).toBe(204);
  expect(await rows(one)).toHaveLength(1);
  expect(await rows(two)).toHaveLength(1);
  expect((await call("DELETE", tablet.token)).statusCode).toBe(204);
  expect(await rows(one)).toEqual([]);
});

it("refuses browsers, admins, strangers and anything that names a person or school", async () => {
  const owner = await signIn(one, "owner");
  const browser = await signIn(one, "owner", "web");
  const body = { expoPushToken: expoPushToken() };
  const admin = await app.authCrypto.access({
    role: "admin",
    schoolId: null,
    platform: "web",
    userId: randomUUID(),
    sessionId: randomUUID(),
  });
  for (const method of ["POST", "DELETE"] as const) {
    const payload = method === "POST" ? body : undefined;
    for (const token of [browser.token, admin])
      expect((await call(method, token, payload)).statusCode).toBe(403);
    expect((await call(method, undefined, payload)).statusCode).toBe(401);
    expect((await call(method, "wrong", payload)).statusCode).toBe(401);
    const url = `/v1/devices?school_id=${two.schoolId}`;
    expect((await call(method, owner.token, payload, url)).statusCode).toBe(400);
    expect((await call(method, owner.token, { ...payload, userId: owner.userId })).statusCode).toBe(
      400,
    );
    const outdated = await app.inject({
      method,
      url: "/v1/devices",
      headers: headers(owner.token, "invalid"),
      payload,
    });
    expect(outdated.statusCode).toBe(426);
  }
  for (const extra of [
    { schoolId: two.schoolId },
    { userId: owner.userId },
    { platform: "ios" },
    { sessionId: owner.sessionId },
  ])
    expect((await call("POST", owner.token, { ...body, ...extra })).statusCode).toBe(400);
  for (const bad of [
    "",
    "ExponentPushToken[]",
    "ExponentPushToken[a b]",
    "ExponentPushToken[a][b]",
    "https://evil.example",
    ` ${body.expoPushToken}`,
    `ExponentPushToken[${"a".repeat(300)}]`,
    7,
    null,
  ])
    expect((await call("POST", owner.token, { expoPushToken: bad })).statusCode).toBe(400);
  expect((await call("POST", owner.token)).statusCode).toBe(400);
  expect(await rows(one)).toEqual([]);
});

it("works in a read-only school and ends with the sign-in", async () => {
  const set = (planStatus: "active" | "expired" | "suspended") =>
    withSchool(two.schoolId, (tx) =>
      tx.school.update({ where: { id: two.schoolId }, data: { planStatus } }),
    );
  const owner = await signIn(two, "owner");
  const others = (await rows(two)).length;
  for (const status of ["expired", "suspended"] as const) {
    await set(status);
    await register(owner.token, expoPushToken());
    expect(await rows(two)).toHaveLength(others + 1);
    expect((await call("DELETE", owner.token)).statusCode).toBe(204);
  }
  await set("active");
  const phone = expoPushToken();
  await register(owner.token, phone);
  const logout = await app.inject({
    method: "POST",
    url: "/v1/auth/logout",
    headers: headers(),
    payload: { refreshToken: owner.refreshToken },
  });
  expect(logout.statusCode).toBe(204);
  expect(await phones(two)).not.toHaveProperty([phone]);
  // The access token has minutes left, but its session ended.
  expect((await call("POST", owner.token, { expoPushToken: phone })).statusCode).toBe(401);
  expect(await phones(two)).not.toHaveProperty([phone]);
});

it("never registers a phone for a sign-in that ends at the same moment", async () => {
  for (let round = 0; round < 5; round++) {
    const trainer = await signIn(one, "trainer");
    const phone = expoPushToken();
    const [, logout] = await Promise.all([
      call("POST", trainer.token, { expoPushToken: phone }),
      app.inject({
        method: "POST",
        url: "/v1/auth/logout",
        headers: headers(),
        payload: { refreshToken: trainer.refreshToken },
      }),
    ]);
    expect(logout.statusCode).toBe(204);
    expect(await phones(one)).not.toHaveProperty([phone]);
  }
});
