import { releaseDeviceToken, type Tx } from "@ds/db";
import type { SessionIdentity } from "@ds/shared/contract";
import { AppError } from "../../plugins/errors.js";
import { liveSession, lockedUser } from "../auth/session.js";

/** The sign-in on this phone. Browsers have no push in phase 1. */
async function phoneSession(tx: Tx, session: SessionIdentity) {
  const { schoolId, userId, sessionId, platform } = session;
  if (!schoolId || platform === "web") throw new AppError(403, "FORBIDDEN", "Use the mobile app");
  // Take turns with a sign-out, password change or deactivation, and lose to it.
  await lockedUser(tx, userId);
  await liveSession(tx, session);
  return { schoolId, userId, sessionId, platform };
}

/**
 * Send this person's pushes to this phone. A phone belongs to whoever signed in last, so
 * its token leaves any earlier person or school. Each sign-in has at most one token.
 */
export async function registerDevice(
  tx: Tx,
  session: SessionIdentity,
  expoPushToken: string,
  appVersion: string,
  at: Date,
) {
  const phone = await phoneSession(tx, session);
  const seen = { lastSeenAt: at, appVersion };
  const { count } = await tx.deviceToken.updateMany({
    where: { ...phone, expoPushToken },
    data: seen,
  });
  if (count) return;
  await releaseDeviceToken(tx, expoPushToken);
  await tx.deviceToken.deleteMany({ where: { sessionId: phone.sessionId } });
  await tx.deviceToken.create({ data: { ...phone, ...seen, expoPushToken, createdAt: at } });
}

/** Stop pushes to this phone. The person stays signed in, and other phones keep theirs. */
export async function removeDevice(tx: Tx, session: SessionIdentity) {
  const { sessionId } = await phoneSession(tx, session);
  await tx.deviceToken.deleteMany({ where: { sessionId } });
}
