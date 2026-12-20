import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withSchool } from "@ds/db";
import { createLocalLogoStore, type LogoStore } from "@ds/integrations/storage";
import type { Logo } from "@ds/shared/contract";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../../plugins/errors.js";
import { actor, invalid, missing } from "../common.js";
import { logoKey, replaceLogo } from "./service.js";

function storage() {
  if ((process.env.STORAGE_DRIVER ?? "local") !== "local")
    throw new AppError(503, "SERVICE_UNAVAILABLE", "Logo storage unavailable");
  const root = fileURLToPath(new URL("../../../../../../", import.meta.url));
  return createLocalLogoStore(resolve(root, process.env.STORAGE_LOCAL_DIR || ".data/storage"));
}
function dimensions(w: number, h: number) {
  return w > 0 && h > 0 && w <= 4096 && h <= 4096;
}
function valid(bytes: Buffer, png: boolean) {
  if (bytes.length < 32 || bytes.length > 524288) return false;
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
export async function readLogo(req: FastifyRequest): Promise<Logo> {
  const key = await req.withSchool(logoKey);
  if (!key?.startsWith(`schools/${actor(req.session).schoolId}/logos/`)) missing();
  const data = await storage()
    .get(key)
    .catch(() => missing());
  return {
    mimeType: key.endsWith(".png") ? "image/png" : "image/jpeg",
    base64: Buffer.from(data).toString("base64"),
  };
}
// A failed PUT may have committed before its connection dropped. Wait for the
// school writer and read the reference even if the plan has just expired.
async function discardUnpublished(store: LogoStore, schoolId: string, key: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const current = await withSchool(schoolId, async (tx) => {
        await tx.$queryRaw`SELECT id FROM schools WHERE id=${schoolId}::uuid FOR SHARE`;
        return logoKey(tx);
      });
      if (current !== key) await store.remove(key);
      return;
    } catch {
      if (attempt === 1)
        process.emitWarning("Could not verify staged logo cleanup. Reconcile local storage.");
    }
  }
}
export async function saveLogo(req: FastifyRequest, input?: Logo) {
  const store = storage(),
    who = actor(req.session);
  const prefix = `schools/${who.schoolId}/logos/`;
  let key: string | null = null;
  if (input) {
    const png = input.mimeType === "image/png",
      bytes = Buffer.from(input.base64, "base64");
    if (bytes.toString("base64") !== input.base64 || !valid(bytes, png))
      invalid("Choose a valid PNG or JPEG up to 512 KiB and 4096 px");
    key = prefix + randomUUID() + (png ? ".png" : ".jpg");
    await store.put(key, bytes);
  }
  let old: string | null;
  try {
    old = await req.withSchool((tx) => replaceLogo(tx, key, who));
  } catch (error) {
    if (key) await discardUnpublished(store, who.schoolId, key);
    throw error;
  }
  if (old?.startsWith(prefix))
    await store.remove(old).catch(() => process.emitWarning("Old logo cleanup failed"));
}
