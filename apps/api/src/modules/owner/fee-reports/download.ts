import { exportFilename, exportKey, exportStore } from "@ds/integrations/storage";
import type { ExportDownload } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../../plugins/errors.js";
import { actor, missing } from "../common.js";
import { formatSchema } from "./schema.js";

function expired(): never {
  throw new AppError(410, "REPORT_EXPIRED", "This file has expired. Create a new export.");
}

export async function downloadExport(req: FastifyRequest, id: string): Promise<ExportDownload> {
  const { schoolId, actorId } = actor(req.session);
  const row = await req.withSchool((tx) =>
    tx.reportExport.findFirstOrThrow({ where: { id, requestedBy: actorId } }),
  );
  if (row.status === "expired" || (row.expiresAt && now() >= row.expiresAt)) expired();
  if (row.status === "failed")
    throw new AppError(409, "REPORT_FAILED", "This export failed. Try a shorter period.");
  if (row.status !== "ready")
    throw new AppError(409, "REPORT_NOT_READY", "The file is still being prepared.");
  const format = formatSchema.parse(row.format);
  const key = exportKey(schoolId, row.id, format);
  if (row.fileKey !== key || !row.expiresAt || !row.asOf || !row.publishedAt || !row.sha256)
    missing();
  const filename = exportFilename(key, schoolId);
  try {
    const store = exportStore(schoolId);
    // The store validates the bytes. Bind them to this exact publication before disclosure.
    const { bytes, metadata, versionId } = await store.read(key);
    if (
      metadata.exportId !== row.id ||
      metadata.sha256 !== row.sha256 ||
      metadata.format !== format ||
      metadata.view !== row.view ||
      metadata.period !== row.period ||
      metadata.asOf !== row.asOf.toISOString() ||
      metadata.publishedAt !== row.publishedAt.toISOString() ||
      (versionId ?? null) !== row.versionId
    )
      throw Error();
    if ("signGet" in store) {
      if (!versionId) throw Error();
      const signingDate = now();
      const seconds = Math.min(3600, Math.floor((+row.expiresAt - +signingDate) / 1000));
      if (seconds < 1) expired();
      const url = await store.signGet(key, seconds, versionId, signingDate);
      // S3 signs to whole-second precision.
      const deadline = new Date((Math.floor(+signingDate / 1000) + seconds) * 1000);
      if (now() >= deadline) expired();
      return { kind: "s3", format, filename, url, expiresAt: deadline.toISOString() };
    }
    if (versionId) throw Error();
    const base64 = Buffer.from(bytes).toString("base64");
    if (now() >= row.expiresAt) expired();
    return { kind: "local", format, filename, base64 };
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (now() >= row.expiresAt) expired();
    const message = "The file is unavailable. Try again later.";
    throw new AppError(503, "SERVICE_UNAVAILABLE", message, { cause: error });
  }
}
