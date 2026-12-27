import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { type SessionIdentity, sessionIdentitySchema } from "@ds/shared/contract";
import { SettingError } from "@ds/shared/settings";
import { now } from "@ds/shared/time";
import { jwtVerify, SignJWT } from "jose";

const claims = sessionIdentitySchema.refine((s) =>
  s.role === "admin" ? s.schoolId === null && s.platform === "web" : s.schoolId !== null,
);
const issuer = "driving-school-api";
export const accessSeconds = 900;
export const sessionSeconds = 30 * 24 * 60 * 60;

export function randomToken() {
  return randomBytes(32).toString("base64url");
}
export function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function secret(name: string) {
  const value = process.env[name];
  // At least 32 bytes.
  if (!value || Buffer.byteLength(value) < 32) throw new SettingError(name);
  return value;
}

export function authCrypto() {
  const jwtKey = Buffer.from(secret("JWT_ACCESS_SECRET"));
  const pepper = secret("REFRESH_TOKEN_PEPPER");
  const aes = Buffer.from(process.env.DATA_ENCRYPTION_KEY ?? "", "base64");
  // Exactly 32 bytes, written in base64.
  if (aes.length !== 32) throw new SettingError("DATA_ENCRYPTION_KEY");
  const digest = (purpose: string, value: string) => {
    const key = createHmac("sha256", pepper).update(`driving-school-auth:v1:${purpose}`).digest();
    return createHmac("sha256", key).update(value).digest("base64url");
  };
  return {
    digest,
    async access(identity: SessionIdentity) {
      const at = Math.floor(now().getTime() / 1000);
      return new SignJWT({
        sid: identity.sessionId,
        school: identity.schoolId,
        role: identity.role,
        platform: identity.platform,
      })
        .setProtectedHeader({ alg: "HS256", typ: "at+jwt" })
        .setSubject(identity.userId)
        .setIssuer(issuer)
        .setAudience("driving-school-app")
        .setIssuedAt(at)
        .setExpirationTime(at + accessSeconds)
        .sign(jwtKey);
    },
    async readAccess(token: string) {
      try {
        const { payload } = await jwtVerify(token, jwtKey, {
          algorithms: ["HS256"],
          issuer,
          audience: "driving-school-app",
          typ: "at+jwt",
          requiredClaims: ["exp", "iat", "sub"],
          currentDate: now(),
        });
        return claims.parse({
          sessionId: payload.sid,
          userId: payload.sub,
          schoolId: payload.school,
          role: payload.role,
          platform: payload.platform,
        });
      } catch {
        return null;
      }
    },
    refresh(identity: SessionIdentity) {
      const data = Buffer.from(JSON.stringify(identity)).toString("base64url");
      const body = `${data}.${randomToken()}`;
      return `${body}.${digest("refresh-auth", body)}`;
    },
    readRefresh(token: string) {
      const [data, nonce, mac, ...extra] = token.split(".");
      if (
        !data ||
        !nonce ||
        !mac ||
        extra.length ||
        !equal(digest("refresh-auth", `${data}.${nonce}`), mac)
      )
        return null;
      try {
        return claims.parse(JSON.parse(Buffer.from(data, "base64url").toString()));
      } catch {
        return null;
      }
    },
    encrypt(key: string, userId: string) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", aes, iv);
      cipher.setAAD(Buffer.from(`admin-totp:${userId}`));
      const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
      return [iv, data, cipher.getAuthTag()].map((part) => part.toString("base64url")).join(".");
    },
    decrypt(value: string, userId: string) {
      const parts = value.split(".").map((part) => Buffer.from(part, "base64url"));
      const [iv, data, tag] = parts;
      if (parts.length !== 3 || !iv || iv.length !== 12 || !data || !tag || tag.length !== 16)
        throw new Error("Invalid encrypted credential");
      const cipher = createDecipheriv("aes-256-gcm", aes, iv);
      cipher.setAAD(Buffer.from(`admin-totp:${userId}`));
      cipher.setAuthTag(tag);
      return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
    },
  };
}
export type AuthCrypto = ReturnType<typeof authCrypto>;
