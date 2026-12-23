import { maxLogoBytes } from "./types.js";

// A failed exclusive file creation or conditional S3 write can mean another
// object already owns the key. Its contents must survive upload cleanup.
export function logoKeyConflict(error: unknown) {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && error.code === "EEXIST") return true;
  if (
    "name" in error &&
    (error.name === "PreconditionFailed" || error.name === "ConditionalRequestConflict")
  )
    return true;
  const metadata = "$metadata" in error && error.$metadata;
  return (
    !!metadata &&
    typeof metadata === "object" &&
    "httpStatusCode" in metadata &&
    (metadata.httpStatusCode === 409 || metadata.httpStatusCode === 412)
  );
}

function dimensions(w: number, h: number) {
  return w > 0 && h > 0 && w <= 4096 && h <= 4096;
}
export function validatedLogo(data: Uint8Array, mime: "image/png" | "image/jpeg") {
  const bytes = Buffer.from(data);
  const png = mime === "image/png";
  if (bytes.length < 32 || bytes.length > maxLogoBytes) return false;
  if (png)
    return (
      bytes.subarray(0, 16).toString("hex") === "89504e470d0a1a0a0000000d49484452" &&
      dimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) &&
      bytes.subarray(-8, -4).toString() === "IEND"
    );
  if (bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9)
    return false;
  for (let i = 2; i + 10 < bytes.length && bytes[i] === 255; ) {
    const marker = bytes[i + 1],
      size = bytes.readUInt16BE(i + 2);
    if (size < 2 || i + 2 + size > bytes.length) return false;
    if (marker === 192 || marker === 193 || marker === 194)
      return size >= 8 && dimensions(bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5));
    i += 2 + size;
  }
  return false;
}
