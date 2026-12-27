import { randomUUID } from "node:crypto";
import { withSchool } from "@ds/db";
import {
  type LogoStore,
  logoKeyConflict,
  logoStore,
  validatedLogo,
} from "@ds/integrations/storage";
import type { Logo } from "@ds/shared/contract";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../../plugins/errors.js";
import { aboutRequest } from "../../../plugins/request-log.js";
import { actor, invalid, missing } from "../common.js";
import { logoInUse, logoKey, replaceLogo } from "./service.js";

function storage(schoolId: string) {
  try {
    return logoStore(schoolId);
  } catch (cause) {
    throw new AppError(503, "SERVICE_UNAVAILABLE", "Logo storage unavailable", { cause });
  }
}
export async function readLogo(req: FastifyRequest): Promise<Logo> {
  const key = await req.withSchool(logoKey);
  if (!key) missing();
  const data = await storage(actor(req.session).schoolId)
    .get(key)
    .catch((error) => {
      req.server.monitor.warn("logo_unreadable", aboutRequest(req), error);
      return missing();
    });
  const mimeType = key.endsWith(".png") ? "image/png" : "image/jpeg";
  if (!validatedLogo(data, mimeType)) missing();
  return { mimeType, base64: Buffer.from(data).toString("base64") };
}
// A failed PUT may have committed before its connection dropped. Issuing a
// receipt also retains the then-current logo. Synchronize with both writers
// even if the plan expired. A replacement always generates a fresh key.
async function discardUnreferenced(req: FastifyRequest, store: LogoStore, key: string) {
  const { schoolId } = actor(req.session);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const referenced = await withSchool(schoolId, async (tx) => {
        await tx.$queryRaw`SELECT id FROM schools WHERE id=${schoolId}::uuid FOR SHARE`;
        return logoInUse(tx, key);
      });
      if (!referenced) await store.remove(key);
      return;
    } catch (error) {
      if (attempt === 1) req.server.monitor.warn("logo_left_behind", aboutRequest(req), error);
    }
  }
}
export async function saveLogo(req: FastifyRequest, input?: Logo) {
  const who = actor(req.session),
    store = storage(who.schoolId);
  const prefix = `schools/${who.schoolId}/logos/`;
  let key: string | null = null;
  if (input) {
    const png = input.mimeType === "image/png",
      bytes = Buffer.from(input.base64, "base64");
    if (bytes.toString("base64") !== input.base64 || !validatedLogo(bytes, input.mimeType))
      invalid("Choose a valid PNG or JPEG up to 512 KiB and 4096 px");
    key = prefix + randomUUID() + (png ? ".png" : ".jpg");
    try {
      await store.put(key, bytes);
    } catch (error) {
      // A lost acknowledgement can leave a completed upload without a database reference.
      if (!logoKeyConflict(error)) await discardUnreferenced(req, store, key);
      const message = "Logo upload failed. Try again.";
      throw new AppError(503, "SERVICE_UNAVAILABLE", message, { cause: error });
    }
  }
  let old: string | null;
  try {
    old = await req.withSchool((tx) => replaceLogo(tx, key, who));
  } catch (error) {
    if (key) await discardUnreferenced(req, store, key);
    throw error;
  }
  if (old?.startsWith(prefix)) await discardUnreferenced(req, store, old);
}
