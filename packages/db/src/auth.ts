import { withUnscopedUser } from "./client.js";
import type { User } from "./generated/prisma/client.js";

type LoginUser = Pick<
  User,
  "id" | "schoolId" | "role" | "passwordHash" | "isActive" | "mustChangePassword" | "totpSecretEnc"
>;

export async function findUserForLogin(login: string): Promise<LoginUser | null> {
  const [user] = await withUnscopedUser(
    (tx) =>
      tx.$queryRaw<LoginUser[]>`
      SELECT id, school_id AS "schoolId", role::text AS role, password_hash AS "passwordHash",
             is_active AS "isActive", must_change_password AS "mustChangePassword",
             totp_secret_enc AS "totpSecretEnc"
      FROM public.auth_find_user(${login})
    `,
  );
  return user ?? null;
}
