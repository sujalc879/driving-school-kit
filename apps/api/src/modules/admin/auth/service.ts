import type { Tx } from "@ds/db";
import { AppError } from "../../../plugins/errors.js";
import { type AuthCrypto, equal } from "../../auth/crypto.js";
import { lockedUser, matchesTicket, startSession } from "../../auth/session.js";
import type { Ticket } from "../../auth/state.js";

export const badCode = () =>
  new AppError(401, "INVALID_TOTP", "Invalid or expired authenticator code");

export async function confirmTimeStep(
  tx: Tx,
  crypto: AuthCrypto,
  ticket: Ticket,
  encryptedSecret: string,
  step: bigint,
) {
  const user = await lockedUser(tx, ticket.userId);
  if (
    !matchesTicket(crypto, user, ticket) ||
    (user.totpLastStep !== null && step <= user.totpLastStep)
  )
    throw badCode();
  const sameFactor = ticket.pendingSecret
    ? user.totpSecretEnc === null
    : user.totpSecretEnc &&
      equal(ticket.existingSecretStamp ?? "", crypto.digest("totp-stamp", user.totpSecretEnc));
  if (!sameFactor) throw badCode();
  await tx.user.update({
    where: { id: user.id },
    data: { totpSecretEnc: encryptedSecret, totpLastStep: step },
  });
  return user.mustChangePassword ? null : startSession(tx, crypto, user, "web");
}
