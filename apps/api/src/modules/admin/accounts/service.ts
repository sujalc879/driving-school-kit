import type { Tx } from "@ds/db";
import { openWhatsapp } from "@ds/integrations/whatsapp";
import { now } from "@ds/shared/time";
import { AppError } from "../../../plugins/errors.js";
import type { AuthCrypto } from "../../auth/crypto.js";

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

function opens(read: () => string) {
  try {
    return !!read();
  } catch {
    return false;
  }
}

/** Count who could no longer sign in or send, because their secret needs another key. */
export async function lockedOut(tx: Tx, crypto: Pick<AuthCrypto, "decrypt">) {
  const users = await tx.user.findMany({
    where: { totpSecretEnc: { not: null } },
    select: { id: true, totpSecretEnc: true },
  });
  const accounts = await tx.whatsappAccount.findMany({
    where: { businessTokenEnc: { not: null } },
    select: { schoolId: true, businessTokenEnc: true, generationId: true },
  });
  return {
    admins: users.filter((user) => !opens(() => crypto.decrypt(user.totpSecretEnc ?? "", user.id)))
      .length,
    schools: accounts.filter(
      ({ schoolId, businessTokenEnc, generationId }) =>
        !opens(() => openWhatsapp(businessTokenEnc ?? "", schoolId, "token", generationId ?? "")),
    ).length,
  };
}
