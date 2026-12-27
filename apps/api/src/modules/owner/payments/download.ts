import { receiptFilename, receiptKey, receiptStore } from "@ds/integrations/storage";
import type { Download } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../../plugins/errors.js";
import { actor, missing } from "../common.js";

export async function downloadReceipt(req: FastifyRequest, id: string): Promise<Download> {
  const { schoolId } = actor(req.session);
  const file = await req.withSchool((tx) =>
    tx.receiptFile.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        kind: true,
        pdfKey: true,
        sha256: true,
        renderStatus: true,
        renderInput: true,
        payment: { select: { receiptNo: true } },
      },
    }),
  );
  if (file.renderStatus !== "ready") {
    if (!file.renderInput)
      throw new AppError(409, "RECEIPT_RENDER_FAILED", "Historical receipt unavailable");
    if (file.renderStatus === "failed")
      throw new AppError(409, "RECEIPT_RENDER_FAILED", "Receipt rendering failed.");
    throw new AppError(409, "RECEIPT_NOT_READY", "Receipt is still being prepared.");
  }
  const key = receiptKey(schoolId, file.payment.receiptNo, file.kind);
  if (file.pdfKey !== key || !file.sha256) missing();
  const filename = receiptFilename(key, schoolId);
  try {
    const store = receiptStore(schoolId);
    const { bytes, metadata, versionId } = await store.read(key);
    if (metadata.receiptFileId !== file.id || metadata.sha256 !== file.sha256) throw Error();
    if ("signGet" in store) {
      // Never sign a moving key after checking the bytes of one specific version.
      if (!versionId) throw Error();
      const expiresAt = new Date(+now() + 3600000).toISOString();
      return { kind: "s3", filename, url: await store.signGet(key, 3600, versionId), expiresAt };
    }
    return { kind: "local", filename, base64: Buffer.from(bytes).toString("base64") };
  } catch (cause) {
    const message = "Receipt is unavailable. Try again later.";
    throw new AppError(503, "SERVICE_UNAVAILABLE", message, { cause });
  }
}
