import type { Tx } from "@ds/db";
import { now } from "@ds/shared/time";
import { AppError } from "../../../plugins/errors.js";

type Account = { email: string; name: string; passwordHash: string };

/**
 * Create a company admin, or give an existing one a fresh start: a temporary password, a new
 * authenticator and no open sign-in. The person has to replace the password at once.
 */
export async function resetAdmin(tx: Tx, { email, name, passwordHash }: Account) {
  const fresh = {
    passwordHash,
    isActive: true,
    mustChangePassword: true,
    totpSecretEnc: null,
    totpLastStep: null,
  };
  const known = await tx.user.findUnique({ where: { email }, select: { id: true, role: true } });
  if (!known) {
    await tx.user.create({ data: { ...fresh, email, name, role: "admin" } });
    return "created" as const;
  }
  if (known.role !== "admin")
    throw new AppError(409, "ALREADY_EXISTS", "This address belongs to a school account");
  await tx.user.update({ where: { id: known.id }, data: fresh });
  await tx.authSession.updateMany({
    where: { userId: known.id, revokedAt: null },
    data: { revokedAt: now() },
  });
  return "reset" as const;
}
