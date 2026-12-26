import { findUserForLogin } from "@ds/db";
import type { Platform } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { Secret } from "otpauth";
import { authenticate } from "../../plugins/auth.js";
import { AppError } from "../../plugins/errors.js";
import { randomToken } from "./crypto.js";
import {
  badPassword,
  checkRealm,
  checkTransport,
  deliver,
  denied,
  forbidden,
  liveSession,
  lockedUser,
  matchesTicket,
  type Realm,
  scoped,
  startSession,
} from "./session.js";
import type { Ticket } from "./state.js";

const dummyHash = hash(randomToken());
export const issuer = "Driving School";
export function passwordTicket(app: FastifyInstance, data: Ticket) {
  return app.authState
    .issue({
      ...data,
      purpose: "password",
      existingSecretStamp: undefined,
      pendingSecret: undefined,
    })
    .then((ticket) => ({ next: "change_password" as const, ticket }));
}
export async function login(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
  body: { login: string; password: string; platform: Platform },
) {
  const { platform } = body;
  checkTransport(req, platform);
  // Checking a password takes real work, so one visitor can't try login after login either.
  // Phone networks put many people behind one address. That is why the first number is high.
  await app.authState.limit(reply, "login-address", req.ip, 100, 900);
  await app.authState.limit(reply, "login", `${body.login}\0${req.ip}`, 5, 900);
  const found = await findUserForLogin(body.login);
  const correct = await verify(found?.passwordHash ?? (await dummyHash), body.password);
  if (
    !correct ||
    !found?.isActive ||
    (found.role === "admin" && !body.login.includes("@")) ||
    (found.role === "trainer" && body.login.includes("@"))
  )
    throw badPassword();
  const binding: Ticket = {
    userId: found.id,
    schoolId: found.schoolId,
    role: found.role,
    platform,
    passwordStamp: app.authCrypto.digest("password-stamp", found.passwordHash),
    purpose: "password",
  };
  if (found.role === "admin") {
    if (platform !== "web") throw new AppError(403, "FORBIDDEN", "Use the web");
    if (found.totpSecretEnc) {
      const challenge = await app.authState.issue({
        ...binding,
        purpose: "totp",
        existingSecretStamp: app.authCrypto.digest("totp-stamp", found.totpSecretEnc),
      });
      return { next: "verify_totp" as const, challenge };
    }
    const setupKey = new Secret({ size: 20 }).base32;
    const challenge = await app.authState.issue({
      ...binding,
      purpose: "totp",
      pendingSecret: app.authCrypto.encrypt(setupKey, found.id),
    });
    return { next: "enrol_totp" as const, issuer, account: body.login, challenge, setupKey };
  }
  const result = await scoped("school", binding, async (tx) => {
    const current = await lockedUser(tx, found.id);
    if (!matchesTicket(app.authCrypto, current, binding)) throw badPassword();
    return current.mustChangePassword ? null : startSession(tx, app.authCrypto, current, platform);
  });
  return result ? deliver(reply, "school", result) : passwordTicket(app, binding);
}

export async function changePassword(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
  realm: Realm,
  body: { ticket: string; newPassword: string } | { currentPassword: string; newPassword: string },
) {
  let binding: Ticket;
  let previous: Awaited<ReturnType<typeof authenticate>> | undefined;
  if ("ticket" in body) {
    const ticket = await app.authState.readPassword(body.ticket);
    if (ticket?.purpose !== "password") throw denied();
    checkRealm(realm, ticket);
    checkTransport(req, ticket.platform);
    await app.authState.limit(reply, "user-rate", ticket.userId, 300, 60);
    binding = ticket;
  } else {
    const id = await authenticate(
      req,
      reply,
      realm,
      realm === "admin" ? ["admin"] : ["owner", "trainer"],
    );
    checkTransport(req, id.platform);
    const account = await scoped(realm, id, (tx) =>
      tx.user.findUnique({ where: { id: id.userId } }),
    );
    if (!account || !(await verify(account.passwordHash, body.currentPassword)))
      throw badPassword();
    binding = {
      purpose: "password",
      userId: id.userId,
      schoolId: id.schoolId,
      role: id.role,
      platform: id.platform,
      passwordStamp: app.authCrypto.digest("password-stamp", account.passwordHash),
    };
    previous = id;
  }
  const old = await scoped(realm, binding, (tx) =>
    tx.user.findUnique({ where: { id: binding.userId } }),
  );
  if (!matchesTicket(app.authCrypto, old, binding)) throw denied();
  if (await verify(old.passwordHash, body.newPassword))
    throw new AppError(400, "INVALID_INPUT", "Choose a different password");
  const newHash = await hash(body.newPassword);
  if ("ticket" in body && !(await app.authState.consume("password", body.ticket))) throw denied();
  const session = await scoped(realm, binding, async (tx) => {
    const user = await lockedUser(tx, binding.userId);
    if (!matchesTicket(app.authCrypto, user, binding)) throw denied();
    if (previous) await liveSession(tx, previous);
    else if (!user.mustChangePassword) throw forbidden();
    const changed = await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash, mustChangePassword: false },
    });
    await tx.authSession.updateMany({
      where: { userId: user.id, schoolId: user.schoolId, revokedAt: null },
      data: { revokedAt: now() },
    });
    if (user.schoolId)
      await tx.deviceToken.deleteMany({
        where: { schoolId: user.schoolId, userId: user.id, sessionId: { not: null } },
      });
    return startSession(tx, app.authCrypto, changed, binding.platform);
  });
  return deliver(reply, realm, session);
}
