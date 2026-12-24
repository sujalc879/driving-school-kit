import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

// The same root key also protects admin TOTP. Derive distinct WhatsApp subkeys.
function key(usage: "aes" | "digest", base64 = process.env.DATA_ENCRYPTION_KEY) {
  const bytes = Buffer.from(base64 ?? "", "base64");
  if (bytes.length !== 32 || bytes.toString("base64") !== base64)
    throw Error("Invalid DATA_ENCRYPTION_KEY");
  return Buffer.from(hkdfSync("sha256", bytes, "ds.whatsapp.v1", usage, 32));
}

function context(school: string, purpose: string, attempt: string) {
  return Buffer.from(JSON.stringify([school, purpose, attempt]));
}

export function sealWhatsapp(
  value: string,
  school: string,
  purpose: string,
  attempt: string,
  keyBase64?: string,
) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key("aes", keyBase64), nonce);
  cipher.setAAD(context(school, purpose, attempt));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64url")}`;
}

export function openWhatsapp(
  value: string,
  school: string,
  purpose: string,
  attempt: string,
  keyBase64?: string,
) {
  const bytes = Buffer.from(value.slice(3), "base64url");
  if (bytes.length < 28 || `v1.${bytes.toString("base64url")}` !== value)
    throw Error("Invalid WhatsApp ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", key("aes", keyBase64), bytes.subarray(0, 12));
  decipher.setAAD(context(school, purpose, attempt));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

export function whatsappDigest(value: string, school: string, purpose: string, keyBase64?: string) {
  return createHmac("sha256", key("digest", keyBase64))
    .update(context(school, purpose, value))
    .digest("hex");
}
