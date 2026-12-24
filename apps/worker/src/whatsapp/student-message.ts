import { createHash } from "node:crypto";
import { type Enrollment, feeStatus, type Message, type Tx, withSchool } from "@ds/db";
import { type ReceiptStore, receiptKey, type S3Receipts } from "@ds/integrations/storage";
import {
  type SendInput,
  templateValues,
  type WhatsappDriver,
  whatsappDigest,
} from "@ds/integrations/whatsapp";
import { skipReason } from "@ds/shared";
import { type TemplateName, templateNameSchema } from "@ds/shared/contract";
import { readCallback } from "./callback.js";
import { matchStudent } from "./identity.js";

type Skipped = { skip: string };

/** The PDF is still being prepared. The render job publishes this message when it is ready. */
export class ReceiptPending extends Error {}
/** The PDF is missing, changed or unreachable. A receipt never goes out without it. */
export class ReceiptUnavailable extends Error {}

/**
 * Check the issued original outside any transaction and return a link that Meta can fetch.
 * The link names one stored version, so later writes can't change what the student gets.
 */
export async function receiptLink(
  { schoolId, relatedId }: Message,
  driver: WhatsappDriver,
  store: ReceiptStore | S3Receipts,
) {
  const payment = await withSchool(schoolId, (tx) =>
    tx.payment.findFirst({
      where: { id: relatedId ?? "" },
      select: { receiptNo: true, receiptFiles: { where: { kind: "original" } } },
    }),
  );
  const file = payment?.receiptFiles[0];
  if (!payment || !file || file.renderStatus === "pending") throw new ReceiptPending();
  const key = receiptKey(schoolId, payment.receiptNo, "original");
  if (file.renderStatus !== "ready" || file.pdfKey !== key || !file.sha256)
    throw new ReceiptUnavailable();
  try {
    const { bytes, metadata, versionId } = await store.read(key);
    if (
      metadata.receiptFileId !== file.id ||
      metadata.sha256 !== file.sha256 ||
      createHash("sha256").update(bytes).digest("hex") !== file.sha256
    )
      throw Error("Receipt does not match its record");
    if ("signGet" in store) {
      if (!versionId) throw Error("Receipt has no fixed version");
      return await store.signGet(key, 3600, versionId);
    }
    // Local files have no public address. Only a simulation may continue without one.
    if (driver.name !== "fake") throw Error("Receipt storage has no public links");
    return "https://example.invalid/receipt.pdf";
  } catch {
    // Storage errors can contain private keys and signed addresses.
    throw new ReceiptUnavailable();
  }
}

type Event = { enrollment: Enrollment; params?: Record<string, string> };

/** Find the event behind a message and check that it still stands. */
async function currentEvent(tx: Tx, message: Message): Promise<Event | Skipped> {
  const id = message.relatedId ?? "";
  if (message.relatedType === "m7_payment") {
    const payment = await tx.payment.findFirst({ where: { id }, include: { enrollment: true } });
    if (payment?.status !== "valid") return { skip: "payment_voided" };
    return { enrollment: payment.enrollment };
  }
  if (message.relatedType === "m7_admission") {
    const enrollment = await tx.enrollment.findFirst({ where: { id } });
    if (!enrollment || enrollment.status === "cancelled") return { skip: "enrollment_cancelled" };
    return { enrollment };
  }
  const lesson = await tx.enrollmentLesson.findFirst({
    where: { activeTickId: id },
    include: { enrollment: true },
  });
  if (!lesson) return { skip: "undone" };
  const { enrollment } = lesson;
  if (message.templateName !== "course_completed") return { enrollment };
  // Undoing an earlier lesson reopens the course while this tick stays valid.
  if (enrollment.status !== "completed") return { skip: "undone" };
  // The student may have paid during the last minute.
  return { enrollment, params: { fee_status: await feeStatus(tx, enrollment) } };
}

/** A stored STOP or an unclear identity counts even while its own job is late or stuck. */
async function waitingEvent(tx: Tx, studentId: string) {
  const rows = await tx.whatsappCallback.findMany({
    where: {
      OR: [
        { kind: "opt_out", status: { in: ["pending", "failed"] } },
        { status: "failed", errorCode: "identity_conflict" },
      ],
    },
  });
  for (const row of rows) {
    const event = readCallback(row);
    const people = [event];
    if (event.kind === "identity") people.push({ ...event, userId: event.previousUserId });
    for (const person of people) {
      const { student, conflicts } = await matchStudent(tx, person);
      if (conflicts.some((c) => c.id === studentId)) return "identity_conflict";
      if (student?.id !== studentId) continue;
      if (event.kind === "opt_out") return "opted_out";
      if (event.kind === "identity") return "identity_conflict";
    }
  }
}

/**
 * The sending gate. It runs in the same transaction as the dispatch marker, so nothing it
 * checks can change before the message is handed over.
 */
export async function studentMessage(
  tx: Tx,
  message: Message,
  connected: boolean,
  documentUrl: string | undefined,
): Promise<{ input: SendInput; params?: Record<string, string> } | Skipped> {
  const { id, schoolId, studentId, templateVersion: version, params } = message;
  const event = await currentEvent(tx, message);
  if ("skip" in event) return event;
  const student = await tx.student.findFirst({ where: { id: studentId ?? "" } });
  if (!student || student.archivedAt) return { skip: "student_archived" };
  const reason = skipReason(student, event.enrollment.createdAt, connected, true);
  if (reason) return { skip: reason };
  if (whatsappDigest(student.phoneE164, schoolId, "recipient") !== message.recipientDigest)
    return { skip: "contact_changed" };
  const waiting = await waitingEvent(tx, student.id);
  if (waiting) return { skip: waiting };
  const name: TemplateName = templateNameSchema.parse(message.templateName);
  const approved = await tx.whatsappTemplate.findFirst({
    where: { name, language: "en", version: version ?? 0, status: "approved" },
    select: { id: true },
  });
  if (!approved) return { skip: "template_not_approved" };
  const current = { ...(params as Record<string, string>), ...event.params };
  return {
    input: {
      kind: "template",
      name,
      version: version ?? 0,
      values: templateValues(name, current),
      to: student.phoneE164,
      correlationId: id,
      documentUrl,
    },
    params: event.params && current,
  };
}
