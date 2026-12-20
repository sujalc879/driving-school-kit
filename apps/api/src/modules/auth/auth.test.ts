import { randomUUID } from "node:crypto";
import * as database from "@ds/db";
import { withPlatform, withSchool } from "@ds/db";
import { authResponseSchema, type Platform, type Role, signedInSchema } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { hash } from "@node-rs/argon2";
import { TOTP } from "otpauth";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../../server.js";

const password = "Disposable initial password";
const changedPassword = "Disposable replacement password";
const origin = new URL(process.env.APP_URL ?? "http://localhost:8081").origin;
const version = { "x-app-version": "0.2.0" };
const instant = "2026-12-13T10:00:00+05:30";
const schools: string[] = [];
const admins: string[] = [];
let passwordHash: string;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  passwordHash = await hash(password);
  app = buildApp();
});
beforeEach(() => {
  setTestNow(instant);
});
afterEach(() => {
  setTestNow(null);
});
afterAll(async () => {
  await app.close();
  await withPlatform(async (tx) => {
    const userWhere = { OR: [{ schoolId: { in: schools } }, { id: { in: admins } }] };
    await tx.user.deleteMany({ where: userWhere });
    await tx.school.deleteMany({ where: { id: { in: schools } } });
  });
});

async function account(
  role: Role = "owner",
  mustChangePassword = false,
  phoneE164?: string,
  email = `${randomUUID()}@example.test`,
) {
  return withPlatform(async (tx) => {
    const school =
      role === "admin"
        ? null
        : await tx.school.create({ data: { name: "Auth test", receiptPrefix: "TEST" } });
    if (school) schools.push(school.id);
    const user = await tx.user.create({
      data: {
        email,
        name: "Auth fixture",
        role,
        schoolId: school?.id,
        phoneE164,
        passwordHash,
        mustChangePassword,
      },
    });
    if (role === "admin") admins.push(user.id);
    return { ...user, email };
  });
}
const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
  app.inject({ method: "POST", url, headers: { ...version, ...headers }, payload });
const login = (identifier: string, platform: Platform = "web", secret = password) =>
  post(
    "/v1/auth/login",
    { login: identifier, password: secret, platform },
    platform === "web" ? { origin } : {},
  );
const get = (url: string, token?: string) =>
  app.inject({
    method: "GET",
    url,
    headers: { ...version, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
function incorrectCode(authenticator: TOTP) {
  // At most three codes can match the accepted clock window.
  const code = ["000000", "000001", "000002", "000003"].find(
    (token) => authenticator.validate({ token, timestamp: now().getTime(), window: 1 }) === null,
  );
  if (!code) throw new Error("Expected an incorrect code");
  return code;
}
const verifyCode = (challenge: string, code: string) =>
  post("/v1/admin/auth/totp", { challenge, code }, { origin });
const schoolRead = "/v1/owner/school-profile";
const schoolList = "/v1/admin/schools";
function advance(seconds: number) {
  setTestNow(new Date(now().getTime() + seconds * 1000).toISOString());
}
async function signed(loginId: string, platform: "android" | "ios" = "android") {
  const response = await login(loginId, platform);
  expect(response.statusCode).toBe(200);
  const result = signedInSchema.parse(response.json());
  if (result.platform === "web") throw new Error("Expected a native fixture session");
  return result;
}

it("requires a second factor before a web admin can list schools", async () => {
  const admin = await account("admin");
  const response = await login(admin.email);
  expect(response.statusCode).toBe(200);
  const setup = authResponseSchema.parse(response.json());
  if (setup.next !== "enrol_totp") throw new Error("Expected first-time enrolment");
  expect(response.headers["set-cookie"]).toBeUndefined();
  expect((await get(schoolList, setup.challenge)).statusCode).toBe(401);
  expect((await get(schoolList)).statusCode).toBe(401);
  const authenticator = new TOTP({ secret: setup.setupKey });
  const code = authenticator.generate({ timestamp: now().getTime() });
  const wrong = incorrectCode(authenticator);
  expect((await verifyCode(setup.challenge, wrong)).statusCode).toBe(401);
  const both = await Promise.all([
    verifyCode(setup.challenge, code),
    verifyCode(setup.challenge, code),
  ]);
  expect(both.map((r) => r.statusCode).sort()).toEqual([200, 401]);
  const confirmed = both.find((r) => r.statusCode === 200);
  if (!confirmed) throw new Error("Expected successful enrolment");
  expect(confirmed.headers["cache-control"]).toBe("no-store");
  expect(confirmed.headers["set-cookie"]).toEqual(expect.stringContaining("Path=/v1/admin/auth"));
  const web = signedInSchema.parse(confirmed.json());
  expect(web.platform).toBe("web");
  expect((await get(schoolList, web.accessToken)).statusCode).toBe(200);
  const transactions = vi.spyOn(database, "withPlatform");
  try {
    expect((await get(schoolRead, web.accessToken)).statusCode).toBe(403);
    expect(transactions).not.toHaveBeenCalled();
  } finally {
    transactions.mockRestore();
  }
  const cookie = String(confirmed.headers["set-cookie"]).split(";")[0] ?? "";
  const renewed = await post("/v1/admin/auth/refresh", {}, { origin, cookie });
  expect(renewed.statusCode).toBe(200);
  const rotated = String(renewed.headers["set-cookie"]).split(";")[0] ?? "";
  expect((await post("/v1/admin/auth/logout", {}, { origin, cookie: rotated })).statusCode).toBe(
    204,
  );
  expect((await get(schoolList, web.accessToken)).statusCode).toBe(401);
  const stored = await withPlatform((tx) => tx.user.findUniqueOrThrow({ where: { id: admin.id } }));
  expect(stored.totpSecretEnc).toBeTruthy();
  expect(stored.totpSecretEnc).not.toContain(setup.setupKey);
  const later = authResponseSchema.parse((await login(admin.email)).json());
  if (later.next !== "verify_totp") throw new Error("Expected mandatory verification");
  expect((await verifyCode(later.challenge, code)).statusCode).toBe(401);
  const fresh = authResponseSchema.parse((await login(admin.email)).json());
  if (fresh.next !== "verify_totp") throw new Error("Expected verification");
  advance(30);
  expect(
    (await verifyCode(fresh.challenge, authenticator.generate({ timestamp: now().getTime() })))
      .statusCode,
  ).toBe(200);
  expect((await login(admin.email, "android")).statusCode).toBe(403);
});

it("normalizes login keys and throttles the sixth wrong password for fifteen minutes", async () => {
  const owner = await account();
  const denial = {
    error: { code: "INVALID_CREDENTIALS", message: "Invalid credentials", details: {} },
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    const result = await login(
      attempt % 2 ? owner.email.toUpperCase() : owner.email,
      "android",
      "wrong",
    );
    expect(result.statusCode).toBe(401);
    expect(result.json()).toEqual(denial);
  }
  const sixth = await login(owner.email, "android", "wrong");
  expect(sixth.statusCode).toBe(429);
  expect(sixth.json().error.message).toBe("Too many attempts");
  expect(Number(sixth.headers["retry-after"])).toBe(900);
  expect((await login(`${randomUUID()}@example.test`, "android")).json()).toEqual(denial);
  advance(900);
  expect((await login(owner.email, "android")).statusCode).toBe(200);
});

it("forces a temporary password change, consumes tickets once and rejects stale credentials", async () => {
  const owner = await account("owner", true);
  const first = authResponseSchema.parse((await login(owner.email, "android")).json());
  if (first.next !== "change_password") throw new Error("Expected restricted change ticket");
  expect((await get(schoolRead, first.ticket)).statusCode).toBe(401);
  expect((await post("/v1/auth/refresh", { refreshToken: first.ticket })).statusCode).toBe(401);
  const body = { ticket: first.ticket, newPassword: changedPassword };
  expect(
    (await post("/v1/auth/change-password", { ticket: first.ticket, newPassword: password }))
      .statusCode,
  ).toBe(400);
  const changed = await post("/v1/auth/change-password", body);
  expect(changed.statusCode).toBe(200);
  expect((await post("/v1/auth/change-password", body)).statusCode).toBe(401);
  const native = signedInSchema.parse(changed.json());
  expect((await get(schoolRead, native.accessToken)).statusCode).toBe(200);
  expect((await login(owner.email, "android")).statusCode).toBe(401);
  const headers = { authorization: `Bearer ${native.accessToken}` };
  expect(
    (
      await post(
        "/v1/auth/change-password",
        { currentPassword: changedPassword, newPassword: changedPassword },
        headers,
      )
    ).statusCode,
  ).toBe(400);
  expect(
    (
      await post(
        "/v1/auth/change-password",
        { currentPassword: changedPassword, newPassword: "Another replacement password" },
        headers,
      )
    ).statusCode,
  ).toBe(200);
  expect((await get(schoolRead, native.accessToken)).statusCode).toBe(401);
});

it("rotates once and commits revocation on authentic reuse without revoking another device", async () => {
  const owner = await account();
  const a = await signed(owner.email);
  const b = await signed(owner.email, "ios");
  const schoolId = owner.schoolId;
  if (!schoolId) throw new Error("Expected tenant");
  const sessionA = await app.authCrypto.readAccess(a.accessToken);
  const sessionB = await app.authCrypto.readAccess(b.accessToken);
  if (!sessionA || !sessionB) throw new Error("Missing session");
  await withSchool(schoolId, (tx) =>
    tx.deviceToken.createMany({
      data: [sessionA, sessionB].map((s) => ({
        schoolId,
        userId: owner.id,
        sessionId: s.sessionId,
        platform: s.platform,
        appVersion: "0.2.0",
        expoPushToken: `test-${s.sessionId}`,
        lastSeenAt: now(),
      })),
    }),
  );
  const refresh = (refreshToken: string) => post("/v1/auth/refresh", { refreshToken });
  expect((await refresh(`${a.refreshToken}x`)).statusCode).toBe(401);
  expect((await get(schoolRead, a.accessToken)).statusCode).toBe(200);
  advance(901);
  expect((await get(schoolRead, a.accessToken)).statusCode).toBe(401);
  const race = await Promise.all([refresh(a.refreshToken), refresh(a.refreshToken)]);
  expect(race.map((r) => r.statusCode).sort()).toEqual([200, 401]);
  const winner = race.find((r) => r.statusCode === 200);
  if (!winner) throw new Error("Expected rotation");
  expect((await refresh(winner.json().refreshToken)).statusCode).toBe(401);
  const other = await refresh(b.refreshToken);
  expect(other.statusCode).toBe(200);
  const rows = await withSchool(schoolId, (tx) =>
    tx.deviceToken.findMany({ where: { userId: owner.id } }),
  );
  expect(rows.map((r) => r.sessionId)).toEqual([sessionB.sessionId]);
  await withSchool(schoolId, (tx) =>
    tx.school.update({ where: { id: schoolId }, data: { planStatus: "expired" } }),
  );
  expect(
    (await post("/v1/auth/logout", { refreshToken: other.json().refreshToken })).statusCode,
  ).toBe(204);
  expect(
    await withSchool(schoolId, (tx) => tx.deviceToken.count({ where: { userId: owner.id } })),
  ).toBe(0);
  expect((await get(schoolRead, other.json().accessToken)).statusCode).toBe(401);
});

it("restricts browser credentials to the trustworthy origin and scoped cookie", async () => {
  const owner = await account();
  const webLogin = () => ({ login: owner.email, password, platform: "web" });
  expect((await post("/v1/auth/login", webLogin())).statusCode).toBe(403);
  expect(
    (await post("/v1/auth/login", webLogin(), { origin: "http://other.test" })).statusCode,
  ).toBe(403);
  expect(
    (await post("/v1/auth/login", { ...webLogin(), platform: "android" }, { origin })).statusCode,
  ).toBe(403);
  const web = await login(owner.email);
  const cookie = String(web.headers["set-cookie"]);
  for (const flag of ["ds_refresh=", "Path=/v1/auth", "HttpOnly", "Secure", "SameSite=Lax"])
    expect(cookie).toContain(flag);
  expect(web.json()).not.toHaveProperty("refreshToken");
  const pair = cookie.split(";")[0] ?? "";
  expect((await post("/v1/auth/refresh", {}, { cookie: pair })).statusCode).toBe(403);
  const rotated = await post("/v1/auth/refresh", {}, { cookie: pair, origin });
  expect(rotated.statusCode).toBe(200);
  expect(rotated.json()).not.toHaveProperty("refreshToken");
  const newer = String(rotated.headers["set-cookie"]).split(";")[0] ?? "";
  const out = await post("/v1/auth/logout", {}, { cookie: newer, origin });
  expect(out.statusCode).toBe(204);
  expect(out.headers["set-cookie"]).toEqual(expect.stringContaining("Path=/v1/auth"));
});

it("expires challenges and restricts a trainer to a normalized phone login", async () => {
  const trainer = await account("trainer", true, "+919999900903");
  expect((await login(trainer.email, "android")).statusCode).toBe(401);
  const response = authResponseSchema.parse((await login("99999 00903", "android")).json());
  if (response.next !== "change_password") throw new Error("Expected trainer change ticket");
  advance(301);
  expect(
    (
      await post("/v1/auth/change-password", {
        ticket: response.ticket,
        newPassword: changedPassword,
      })
    ).statusCode,
  ).toBe(401);
  const admin = await account("admin");
  const setup = authResponseSchema.parse((await login(admin.email)).json());
  if (setup.next !== "enrol_totp") throw new Error("Expected enrolment");
  advance(301);
  const code = new TOTP({ secret: setup.setupKey }).generate({ timestamp: now().getTime() });
  expect((await verifyCode(setup.challenge, code)).statusCode).toBe(401);
  const fresh = authResponseSchema.parse((await login(admin.email)).json());
  if (fresh.next !== "enrol_totp") throw new Error("Expected fresh enrolment");
  const correct = new TOTP({ secret: fresh.setupKey }).generate({ timestamp: now().getTime() });
  const wrong = incorrectCode(new TOTP({ secret: fresh.setupKey }));
  for (let n = 0; n < 5; n++)
    expect((await verifyCode(fresh.challenge, wrong)).statusCode).toBe(401);
  expect((await verifyCode(fresh.challenge, correct)).statusCode).toBe(401);
  expect(await withPlatform((tx) => tx.authSession.count({ where: { userId: admin.id } }))).toBe(0);
});

it("denies inactive users, expired sessions and cross-realm tokens", async () => {
  const owner = await account();
  const session = await signed(owner.email);
  if (!owner.schoolId) throw new Error("Expected tenant");
  const status = (isActive: boolean) =>
    withSchool(owner.schoolId ?? "", (tx) =>
      tx.user.update({ where: { id: owner.id }, data: { isActive } }),
    );
  expect((await get(schoolList, session.accessToken)).statusCode).toBe(403);
  expect((await get(schoolRead, session.refreshToken)).statusCode).toBe(401);
  expect((await post("/v1/auth/refresh", { refreshToken: session.accessToken })).statusCode).toBe(
    401,
  );
  await status(false);
  expect((await get(schoolRead, session.accessToken)).statusCode).toBe(401);
  expect((await post("/v1/auth/refresh", { refreshToken: session.refreshToken })).statusCode).toBe(
    401,
  );
  expect((await login(owner.email, "android")).json().error.code).toBe("INVALID_CREDENTIALS");
  await status(true);
  advance(30 * 24 * 3600);
  expect((await post("/v1/auth/refresh", { refreshToken: session.refreshToken })).statusCode).toBe(
    401,
  );
});

it("limits authenticated requests to 300 per minute for the same user across devices", async () => {
  const owner = await account();
  const first = await signed(owner.email);
  const second = await signed(owner.email, "ios");
  for (let i = 0; i < 300; i++)
    expect((await get(schoolRead, i % 2 ? first.accessToken : second.accessToken)).statusCode).toBe(
      200,
    );
  const tooMany = await get(schoolRead, first.accessToken);
  expect(tooMany.statusCode).toBe(429);
  expect(tooMany.headers["retry-after"]).toBe("60");
  expect((await post("/v1/auth/refresh", { refreshToken: first.refreshToken })).statusCode).toBe(
    429,
  );
  expect((await post("/v1/auth/logout", { refreshToken: second.refreshToken })).statusCode).toBe(
    429,
  );
  advance(60);
  expect((await get(schoolRead, first.accessToken)).statusCode).toBe(200);
}, 15_000);

it("authenticates an owner whose email starts with a plus sign", async () => {
  const owner = await account("owner", false, undefined, `+office-${randomUUID()}@example.test`);
  const credentials = await signed(owner.email);
  expect((await get(schoolRead, credentials.accessToken)).statusCode).toBe(200);
});

it("rejects tenant selectors on every credential exchange before reading credentials", async () => {
  const exchanges = [
    ["/v1/auth/login", { login: "owner@example.test", platform: "web", password }],
    ["/v1/admin/auth/totp", { challenge: "untrusted", code: "123456" }],
    ...["/v1/auth", "/v1/admin/auth"].flatMap(
      (realm) =>
        [
          [`${realm}/refresh`, {}],
          [`${realm}/logout`, {}],
          [`${realm}/change-password`, { ticket: "untrusted", newPassword: changedPassword }],
        ] as const,
    ),
  ] as const;
  for (const [path, payload] of exchanges) {
    const response = await post(`${path}?schoolId=${randomUUID()}`, payload, { origin });
    expect(response.statusCode, path).toBe(400);
    expect(response.json().error.code).toBe("INVALID_INPUT");
  }
});
