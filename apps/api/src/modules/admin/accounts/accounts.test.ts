import { randomBytes, randomUUID } from "node:crypto";
import { withPlatform, withSchool } from "@ds/db";
import { makeWhatsapp } from "@ds/db/test";
import { sealWhatsapp } from "@ds/integrations/whatsapp";
import { now } from "@ds/shared/time";
import { hash } from "@node-rs/argon2";
import { TOTP } from "otpauth";
import { afterEach, expect, it, vi } from "vitest";
import { authCrypto } from "../../auth/crypto.js";
import { fixture } from "../../owner/fixtures.js";
import { adminFixture } from "../fixtures.js";
import { lockedOut, resetAdmin } from "./service.js";

afterEach(() => vi.unstubAllEnvs());
const { app } = adminFixture();
const school = fixture();
const post = (path: string, payload: object) =>
  app.inject({
    method: "POST",
    url: path,
    headers: { "x-app-version": "0.2.0", origin: "http://localhost:8081" },
    payload,
  });
const reset = async (email: string, password: string) => {
  const passwordHash = await hash(password);
  return withPlatform((tx) => resetAdmin(tx, { email, name: "First Admin", passwordHash }));
};
/** Sign in as a new person does: temporary password, authenticator, own password. */
async function firstSignIn(login: string, password: string, newPassword: string) {
  const enrol = (await post("/v1/auth/login", { login, password, platform: "web" })).json();
  expect(enrol.next).toBe("enrol_totp");
  const code = new TOTP({ secret: enrol.setupKey }).generate({ timestamp: +now() });
  const { challenge } = enrol;
  const change = (await post("/v1/admin/auth/totp", { challenge, code })).json();
  expect(change.next).toBe("change_password");
  const { ticket } = change;
  return post("/v1/admin/auth/change-password", { ticket, newPassword });
}

it("creates or resets a company admin", async () => {
  const email = `first-${randomUUID()}@example.test`;
  expect(await reset(email, "temporary-one")).toBe("created");
  const signedIn = await firstSignIn(email, "temporary-one", "my-own-password-1");
  expect(signedIn.statusCode).toBe(200);
  const headers = (response: typeof signedIn) => ({
    "x-app-version": "0.2.0",
    authorization: `Bearer ${response.json().accessToken}`,
  });
  const schools = () => app.inject({ url: "/v1/admin/schools", headers: headers(signedIn) });
  expect((await schools()).statusCode).toBe(200);

  // The phone with the authenticator is lost. The old password and sign-in end with it.
  expect(await reset(email, "temporary-two")).toBe("reset");
  expect((await schools()).statusCode).toBe(401);
  const old = { login: email, password: "my-own-password-1", platform: "web" };
  expect((await post("/v1/auth/login", old)).statusCode).toBe(401);
  const again = await firstSignIn(email, "temporary-two", "my-own-password-2");
  expect((await app.inject({ url: "/v1/admin/schools", headers: headers(again) })).statusCode).toBe(
    200,
  );

  // An owner's address can't be turned into an admin.
  const owner = await withSchool(school.schoolId, (tx) =>
    tx.user.findFirstOrThrow({ where: { role: "owner" } }),
  );
  await expect(reset(owner.email ?? "", "temporary-three")).rejects.toThrow("school account");
  expect(
    await withSchool(school.schoolId, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: owner.id } }),
    ),
  ).toEqual(owner);
});

it("counts who needs the old key after a change", async () => {
  const email = `key-${randomUUID()}@example.test`;
  await reset(email, "temporary-one");
  await firstSignIn(email, "temporary-one", "my-own-password-1");
  await withSchool(school.schoolId, async (tx) => {
    const { id, generationId } = await makeWhatsapp(tx, school.schoolId, now());
    const token = sealWhatsapp("token", school.schoolId, "token", generationId ?? "");
    await tx.whatsappAccount.update({ where: { id }, data: { businessTokenEnc: token } });
  });
  const locked = () => withPlatform((tx) => lockedOut(tx, authCrypto()));
  const today = await locked();
  vi.stubEnv("DATA_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  const changed = await locked();
  expect(changed.admins).toBeGreaterThan(today.admins);
  expect(changed.schools).toBeGreaterThan(today.schools);

  // The way out for an admin: a fresh start, and nothing is left that needs the old key.
  await reset(email, "temporary-two");
  expect((await locked()).admins).toBe(changed.admins - 1);
});
