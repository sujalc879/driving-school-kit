import { randomUUID } from "node:crypto";
import { type AuthSession, type Tx, type User, withPlatform, withSchool } from "@ds/db";
import type { Platform, SessionIdentity, SignedIn } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { AppError } from "../../plugins/errors.js";
import { type AuthCrypto, accessSeconds, equal, sessionSeconds } from "./crypto.js";
import type { Ticket } from "./state.js";

export type Realm = "school" | "admin";
export const denied = () => new AppError(401, "UNAUTHENTICATED", "Please sign in again");
export const forbidden = () => new AppError(403, "FORBIDDEN", "Access denied");
export const badPassword = () => new AppError(401, "INVALID_CREDENTIALS", "Invalid credentials");
export function checkRealm(realm: Realm, identity: { role: string; schoolId: string | null }) {
  if (
    (realm === "admin") !== (identity.role === "admin") ||
    (realm === "admin") !== (identity.schoolId === null)
  )
    throw forbidden();
}

// The realm is selected by route registration. A signed identity may only use its own realm.
export function scoped<T>(
  realm: Realm,
  identity: { schoolId: string | null; role: string },
  fn: (tx: Tx) => Promise<T>,
) {
  checkRealm(realm, identity);
  if (realm === "admin") return withPlatform(fn);
  if (!identity.schoolId) throw forbidden();
  return withSchool(identity.schoolId, fn);
}

export async function lockedUser(tx: Tx, id: string): Promise<User | null> {
  await tx.$queryRaw`SELECT id FROM public.users WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.user.findUnique({ where: { id } });
}

export function matchesTicket(crypto: AuthCrypto, user: User | null, ticket: Ticket): user is User {
  return Boolean(
    user?.isActive &&
      user.id === ticket.userId &&
      user.role === ticket.role &&
      user.schoolId === ticket.schoolId &&
      equal(crypto.digest("password-stamp", user.passwordHash), ticket.passwordStamp),
  );
}

async function storedSession(tx: Tx, id: SessionIdentity) {
  const row = await tx.authSession.findUnique({
    where: { id: id.sessionId },
    include: {
      user: { select: { role: true, schoolId: true, isActive: true, mustChangePassword: true } },
    },
  });
  if (
    !row ||
    row.userId !== id.userId ||
    row.schoolId !== id.schoolId ||
    row.platform !== id.platform ||
    row.user.role !== id.role ||
    row.user.schoolId !== id.schoolId
  )
    throw denied();
  return row;
}
export async function liveSession(tx: Tx, id: SessionIdentity): Promise<AuthSession> {
  const row = await storedSession(tx, id);
  if (
    !row.user.isActive ||
    row.user.mustChangePassword ||
    row.revokedAt ||
    row.expiresAt.getTime() <= now().getTime()
  )
    throw denied();
  return row;
}

async function credentials(crypto: AuthCrypto, id: SessionIdentity) {
  const refreshToken = crypto.refresh(id);
  return {
    next: "signed_in" as const,
    accessToken: await crypto.access(id),
    expiresIn: accessSeconds as 900,
    role: id.role,
    platform: id.platform,
    refreshToken,
  };
}
export async function startSession(tx: Tx, crypto: AuthCrypto, user: User, platform: Platform) {
  const at = now();
  const identity: SessionIdentity = {
    userId: user.id,
    schoolId: user.schoolId,
    role: user.role,
    sessionId: randomUUID(),
    platform,
  };
  const result = await credentials(crypto, identity);
  await tx.authSession.create({
    data: {
      id: identity.sessionId,
      userId: user.id,
      schoolId: user.schoolId,
      platform,
      refreshHash: crypto.digest("refresh-store", result.refreshToken),
      createdAt: at,
      lastUsedAt: at,
      expiresAt: new Date(at.getTime() + sessionSeconds * 1000),
    },
  });
  return { ...result, cookieSeconds: sessionSeconds };
}

function cookie(realm: Realm) {
  return realm === "admin"
    ? { name: "ds_admin_refresh", path: "/v1/admin/auth" }
    : { name: "ds_refresh", path: "/v1/auth" };
}
export function checkTransport(req: FastifyRequest, platform: Platform) {
  const origin = req.headers.origin;
  if (platform === "web") {
    if (origin !== new URL(process.env.APP_URL ?? "http://localhost:8081").origin)
      throw forbidden();
  } else if (origin !== undefined) throw forbidden();
}
export function deliver(
  reply: FastifyReply,
  realm: Realm,
  result: Awaited<ReturnType<typeof startSession>>,
): SignedIn {
  const { refreshToken, cookieSeconds, ...access } = result;
  if (access.platform !== "web") {
    if (access.role === "admin") throw forbidden();
    return { ...access, platform: access.platform, role: access.role, refreshToken };
  }
  const { name, path } = cookie(realm);
  reply.setCookie(name, refreshToken, {
    path,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: cookieSeconds,
  });
  return { ...access, platform: "web" };
}
export function clearCookie(reply: FastifyReply, realm: Realm) {
  const { name, path } = cookie(realm);
  reply.clearCookie(name, { path, httpOnly: true, secure: true, sameSite: "lax" });
}

export async function refreshOrLogout(
  app: FastifyInstance,
  realm: Realm,
  req: FastifyRequest,
  reply: FastifyReply,
  body: { refreshToken?: string },
  logout: boolean,
) {
  const fromBody = body.refreshToken !== undefined;
  const fromCookie = req.cookies[cookie(realm).name];
  if (fromBody && (realm === "admin" || fromCookie || req.headers.origin !== undefined))
    throw forbidden();
  if (!fromBody) checkTransport(req, "web");
  const token = body.refreshToken ?? fromCookie;
  const id = token ? app.authCrypto.readRefresh(token) : null;
  if (!token || !id) throw denied();
  checkRealm(realm, id);
  if ((id.platform === "web") === fromBody) throw forbidden();
  const digest = app.authCrypto.digest("refresh-store", token);
  // A spent credential must reach replay revocation without consuming the user's request budget.
  const observed = await scoped(realm, id, (tx) =>
    logout ? storedSession(tx, id) : liveSession(tx, id),
  );
  if (!observed.revokedAt && equal(observed.refreshHash, digest)) {
    await app.authState.limit(reply, "user-rate", id.userId, 300, 60);
  }
  const result = await scoped(realm, id, async (tx) => {
    // Password changes, new sessions and refreshes lock the user first.
    await lockedUser(tx, id.userId);
    const row = logout ? await storedSession(tx, id) : await liveSession(tx, id);
    const current = equal(row.refreshHash, digest);
    if (!current || logout) {
      if (!row.revokedAt)
        await tx.authSession.update({ where: { id: id.sessionId }, data: { revokedAt: now() } });
      if (id.schoolId)
        await tx.deviceToken.deleteMany({
          where: { schoolId: id.schoolId, userId: id.userId, sessionId: id.sessionId },
        });
      return current ? "logged_out" : "replay";
    }
    const next = await credentials(app.authCrypto, id);
    await tx.authSession.update({
      where: { id: id.sessionId },
      data: {
        refreshHash: app.authCrypto.digest("refresh-store", next.refreshToken),
        lastUsedAt: now(),
      },
    });
    const cookieSeconds = Math.max(
      0,
      Math.ceil((row.expiresAt.getTime() - now().getTime()) / 1000),
    );
    return { ...next, cookieSeconds };
  });
  if (result === "logged_out" || result === "replay") {
    if (id.platform === "web") clearCookie(reply, realm);
    if (result === "replay") throw denied();
    return null;
  }
  return deliver(reply, realm, result);
}
