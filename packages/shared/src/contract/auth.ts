import { z } from "zod";
import { normalizeIndianPhone } from "../phone.ts";

export const platformSchema = z.enum(["web", "android", "ios"]);
export const roleSchema = z.enum(["admin", "owner", "trainer"]);
export type Platform = z.infer<typeof platformSchema>;
export type Role = z.infer<typeof roleSchema>;

export const sessionIdentitySchema = z.strictObject({
  sessionId: z.uuid(),
  userId: z.uuid(),
  schoolId: z.uuid().nullable(),
  role: roleSchema,
  platform: platformSchema,
});
export type SessionIdentity = z.infer<typeof sessionIdentitySchema>;
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const phoneSchema = z
  .string()
  .trim()
  .max(40)
  .transform((input, ctx) => {
    try {
      return normalizeIndianPhone(input);
    } catch {
      ctx.addIssue({ code: "custom", message: "Enter a valid Indian phone number" });
      return z.NEVER;
    }
  });

export const newPasswordSchema = z.string().min(12, "Use at least 12 characters").max(128);
const existingPassword = z.string().min(1).max(1024);
const ticket = z.string().min(1).max(1024);
const token = z.string().min(1).max(4096);
export const loginSchema = z.strictObject({
  login: z.union([emailSchema, phoneSchema]),
  password: existingPassword,
  platform: platformSchema,
});
export const totpSchema = z.strictObject({
  challenge: ticket,
  code: z.string().regex(/^\d{6}$/, "Enter the six-digit code"),
});
export const changePasswordSchema = z.union([
  z.strictObject({ ticket, newPassword: newPasswordSchema }),
  z.strictObject({ currentPassword: existingPassword, newPassword: newPasswordSchema }),
]);
export const refreshSchema = z.strictObject({ refreshToken: token.optional() });

const signedFields = {
  next: z.literal("signed_in"),
  accessToken: token,
  expiresIn: z.literal(900),
  role: roleSchema,
};
export const signedInSchema = z.discriminatedUnion("platform", [
  z.strictObject({ ...signedFields, platform: z.literal("web") }),
  z.strictObject({
    ...signedFields,
    platform: z.enum(["android", "ios"]),
    role: z.enum(["owner", "trainer"]),
    refreshToken: token,
  }),
]);
export const authResponseSchema = z.union([
  signedInSchema,
  z.strictObject({ next: z.literal("change_password"), ticket }),
  z.strictObject({ next: z.literal("verify_totp"), challenge: ticket }),
  z.strictObject({
    next: z.literal("enrol_totp"),
    challenge: ticket,
    issuer: z.string(),
    account: z.string(),
    setupKey: z.string(),
  }),
]);
export type AuthResult = z.infer<typeof authResponseSchema>;
export type SignedIn = z.infer<typeof signedInSchema>;

export const permissions = {
  manageSchools: ["admin"],
  viewPlatform: ["admin"],
  supportView: ["admin"],
  manageSchoolProfile: ["owner"],
  viewFeeReports: ["owner"],
  managePayments: ["owner"],
  manageWhatsApp: ["owner"],
  manageSetup: ["owner"],
  trainerSchedule: ["trainer"],
  classActions: ["trainer", "owner"],
  registerDevice: ["trainer", "owner"],
} as const satisfies Record<string, readonly Role[]>;
