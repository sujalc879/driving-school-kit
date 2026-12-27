import { createHash, randomUUID } from "node:crypto";
import { type ReceiptFile, withSchool } from "@ds/db";
import {
  type LogoStore,
  logoStore,
  ReceiptNotFound,
  type ReceiptStore,
  receiptKey,
  receiptStore,
} from "@ds/integrations/storage";
import { dateOnly, financialYear } from "@ds/shared";
import {
  paymentFieldsSchema,
  type ReceiptJob,
  receiptInputSchema,
  type WaSendJob,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { renderPdf } from "./pdf.js";
import type { ReceiptDocument } from "./template.js";

export type ReceiptDependencies = {
  now: typeof now;
  renderPdf: typeof renderPdf;
  receiptStore: (schoolId: string) => ReceiptStore;
  logoStore: (schoolId: string) => Pick<LogoStore, "get">;
};
const defaults: ReceiptDependencies = { now, renderPdf, receiptStore, logoStore };

type Claim = Pick<ReceiptFile, "claimId" | "claimedAt">;
type Input = {
  doc: ReceiptDocument;
  logoKey: string | null;
  paymentId: string;
};
export const staleBefore = (at: Date) => new Date(at.getTime() - 120_000);
const pending = (id: string, { claimId, claimedAt }: Claim) => ({
  id,
  claimId,
  claimedAt,
  renderStatus: "pending" as const,
});
const released = { claimId: null, claimedAt: null };
/** The receipt message that waits for this payment's PDF. */
const waitingFor = (paymentId: string) =>
  ({
    relatedType: "m7_payment",
    relatedId: paymentId,
    status: "queued",
    dispatchStartedAt: null,
  }) as const;

async function claimInput({ schoolId, receiptFileId: id }: ReceiptJob, claimId: string, at: Date) {
  return withSchool(schoolId, async (tx): Promise<Input | null | undefined> => {
    // An unverified pre-M5 file has no snapshot. Never infer its original contents.
    const updated = await tx.$executeRaw`UPDATE receipt_files
      SET claim_id = ${claimId}::uuid, claimed_at = ${at}
      WHERE id = ${id}::uuid AND render_status = 'pending' AND render_input IS NOT NULL
      AND (claimed_at IS NULL OR claimed_at < ${staleBefore(at)})`;
    if (!updated) return;
    const { kind, logoKey, renderInput, paymentId, payment } =
      await tx.receiptFile.findUniqueOrThrow({
        where: { id },
        select: {
          kind: true,
          logoKey: true,
          renderInput: true,
          paymentId: true,
          payment: {
            select: {
              receiptNo: true,
              paidOn: true,
              amountPaise: true,
              mode: true,
              upiRef: true,
              voidedAt: true,
              voidReason: true,
            },
          },
        },
      });
    const { receiptNo, amountPaise, mode, upiRef, voidedAt, voidReason } = payment;
    const paidOn = dateOnly(payment.paidOn);
    const snapshot = receiptInputSchema.safeParse(renderInput);
    // Keep the claim on invalid data so the final attempt can record the failure.
    if (
      !snapshot.success ||
      snapshot.data.paidPaise < amountPaise ||
      !paymentFieldsSchema.safeParse({ amountPaise, paidOn, mode, upiRef: upiRef ?? undefined })
        .success ||
      receiptNo.split("/")[1] !== financialYear(paidOn)
    )
      return null;
    const terms = { ...snapshot.data, receiptNo, amountPaise, mode, upiRef, paidOn };
    if (kind === "original") return { doc: { ...terms, kind }, logoKey, paymentId };
    if (!voidedAt || !voidReason) return null;
    return {
      doc: { ...terms, kind, voidedAt: voidedAt.toISOString(), voidReason },
      logoKey,
      paymentId,
    };
  });
}

function hash(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

async function publish(
  { schoolId, receiptFileId }: ReceiptJob,
  { doc, logoKey, paymentId }: Input,
  deps: ReceiptDependencies,
) {
  const pdfKey = receiptKey(schoolId, doc.receiptNo, doc.kind);
  const store = deps.receiptStore(schoolId);
  // All fields are scalars. Sort keys to make this independent of JSONB key order.
  const fields = { schoolId, receiptFileId, paymentId, logoKey, ...doc };
  const inputSha256 = hash(JSON.stringify(fields, Object.keys(fields).sort()));

  async function adopt() {
    const { bytes, metadata } = await store.read(pdfKey);
    const sha256 = hash(bytes);
    if (
      metadata.receiptFileId !== receiptFileId ||
      metadata.inputSha256 !== inputSha256 ||
      metadata.sha256 !== sha256
    )
      throw new Error("Receipt mismatch");
    return { pdfKey, sha256 };
  }
  // A previous process may have published before losing the database connection.
  try {
    return await adopt();
  } catch (error) {
    if (!(error instanceof ReceiptNotFound)) throw error;
  }
  const logo = logoKey === null ? null : await deps.logoStore(schoolId).get(logoKey);
  const bytes = await deps.renderPdf(doc, logo);
  const sha256 = hash(bytes);
  const outcome = await store.putIfAbsent(pdfKey, bytes, { receiptFileId, inputSha256, sha256 });
  // Another worker may have printed a byte-different PDF for the very same inputs.
  return outcome === "exists" ? adopt() : { pdfKey, sha256 };
}

export async function failReceipt(
  { schoolId, receiptFileId: id }: ReceiptJob,
  claim: Claim,
  at: Date,
) {
  await withSchool(schoolId, async (tx) => {
    const [failed] = await tx.receiptFile.updateManyAndReturn({
      where: pending(id, claim),
      data: { ...released, renderStatus: "failed" },
      select: { kind: true, paymentId: true },
    });
    if (!failed) return;
    // The receipt message can't go out without its PDF. This alert covers both.
    if (failed.kind === "original")
      await tx.message.updateMany({
        where: waitingFor(failed.paymentId),
        data: { ...released, status: "failed", errorCode: "receipt_unavailable" },
      });
    const audit = await tx.auditLog.create({
      data: { schoolId, entity: "receipt_file", entityId: id, action: "receipt_failed", at },
    });
    const owner = await tx.user.findFirst({
      where: { role: "owner", isActive: true },
      select: { id: true },
    });
    if (owner)
      await tx.pushEvent.create({
        data: {
          schoolId,
          sourceId: audit.id,
          kind: "receipt_failed",
          recipientId: owner.id,
          createdAt: at,
        },
      });
  });
}

/** Render one receipt. The worker that publishes an original returns its message to send. */
export async function renderReceipt(
  job: ReceiptJob,
  deps: ReceiptDependencies = defaults,
  finalAttempt = false,
): Promise<WaSendJob | undefined> {
  const { schoolId, receiptFileId: id } = job;
  const claim = { claimId: randomUUID(), claimedAt: deps.now() };
  const where = pending(id, claim);
  try {
    const input = await claimInput(job, claim.claimId, claim.claimedAt);
    if (input === undefined) return;
    if (!input) throw new Error("Invalid receipt inputs");
    const file = await publish(job, input, deps);
    const message = await withSchool(schoolId, async (tx) => {
      const { count } = await tx.receiptFile.updateMany({
        where,
        data: { ...released, ...file, renderStatus: "ready" },
      });
      if (!count || input.doc.kind !== "original") return null;
      return tx.message.findFirst({
        where: waitingFor(input.paymentId),
        select: { id: true },
      });
    });
    if (message) return { schoolId, messageId: message.id };
  } catch (cause) {
    if (finalAttempt) await failReceipt(job, claim, deps.now());
    else await withSchool(schoolId, (tx) => tx.receiptFile.updateMany({ where, data: released }));
    throw new Error("Receipt rendering failed", { cause });
  }
}
