import { createHmac, timingSafeEqual } from "node:crypto";

export function whatsappSignature(body: Uint8Array, secret: string) {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

/** Check the exact received bytes. Without a configured secret nothing is genuine. */
export function verifyWhatsappSignature(
  body: Uint8Array,
  header: string | string[] | undefined,
  secret: string | undefined,
) {
  // Node joins repeated headers with a comma, so a second signature fails this format.
  if (!secret || typeof header !== "string" || !/^sha256=[a-f0-9]{64}$/.test(header)) return false;
  return timingSafeEqual(Buffer.from(header), Buffer.from(whatsappSignature(body, secret)));
}
