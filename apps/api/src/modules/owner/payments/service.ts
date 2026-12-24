import { skipDeliveries, type Tx, takeReceiptNumber } from "@ds/db";
import { dateOnly, financialYear, istDate, receiptNumber } from "@ds/shared";
import {
  type ReceiptInput,
  type Recorded,
  type RecordPayment,
  receiptInputSchema,
  type Voided,
} from "@ds/shared/contract";
import { enqueueReceipt } from "../../../plugins/after-commit.js";
import { AppError } from "../../../plugins/errors.js";
import { type Actor, audit, invalid } from "../common.js";
import { paymentMessage } from "./messages.js";
import { paid } from "./queries.js";

type Origin = ReceiptInput["origin"];
export function conflict(): never {
  throw new AppError(
    409,
    "REQUEST_CONFLICT",
    "This request was already used for different payment details.",
  );
}
export async function replayPayment(
  tx: Tx,
  input: RecordPayment,
  origin: Origin,
): Promise<Recorded | null> {
  const p = await tx.payment.findFirst({
    where: { clientRequestId: input.clientRequestId },
    include: { receiptFiles: { where: { kind: "original" } } },
  });
  if (!p) return null;
  const original = p.receiptFiles[0];
  if (
    !original ||
    receiptInputSchema.safeParse(original.renderInput).data?.origin !== origin ||
    p.enrollmentId !== input.enrollmentId.toLowerCase() ||
    p.amountPaise !== input.amountPaise ||
    p.mode !== input.mode ||
    dateOnly(p.paidOn) !== input.paidOn ||
    p.upiRef !== (input.upiRef ?? null) ||
    p.note !== (input.note ?? null)
  )
    conflict();
  return {
    paymentId: p.id,
    receiptNo: p.receiptNo,
    enrollmentId: p.enrollmentId,
    originalFileId: original.id,
  };
}
async function lock(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM enrollments WHERE id=${id}::uuid FOR UPDATE`;
}
export async function recordPayment(
  tx: Tx,
  input: RecordPayment,
  who: Actor,
  origin: Origin,
): Promise<{ created: boolean; result: Recorded }> {
  const { schoolId, at, actorId } = who;
  const { amountPaise, mode, paidOn, upiRef, note, clientRequestId } = input;
  await lock(tx, input.enrollmentId);
  const prior = await replayPayment(tx, input, origin);
  if (prior) return { created: false, result: prior };
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id: input.enrollmentId },
    include: { student: true, course: true, school: true },
  });
  if (e.status === "cancelled" || e.student.archivedAt)
    throw new AppError(
      409,
      "ENROLLMENT_NOT_PAYABLE",
      "This enrollment is no longer open for payments.",
    );
  if (paidOn > istDate(at)) invalid("Payment date cannot be in the future.");
  const paidPaise = (await paid(tx, e.id)) + amountPaise;
  const balancePaise = e.feePaise - e.discountPaise - paidPaise;
  if (balancePaise < 0)
    throw new AppError(409, "PAYMENT_EXCEEDS_BALANCE", "Payment exceeds the remaining balance.");
  const renderInput = receiptInputSchema.parse({
    version: 1,
    origin,
    schoolName: e.school.name,
    address: e.school.address,
    studentName: e.student.name,
    courseName: e.course.name,
    feePaise: e.feePaise,
    discountPaise: e.discountPaise,
    paidPaise,
    balancePaise,
  });
  const fy = financialYear(paidOn);
  const receiptNo = receiptNumber(
    e.school.receiptPrefix,
    fy,
    await takeReceiptNumber(tx, schoolId, fy),
  );
  const payment = await tx.payment.create({
    data: {
      schoolId,
      enrollmentId: e.id,
      amountPaise,
      mode,
      paidOn: new Date(paidOn),
      upiRef,
      note,
      clientRequestId,
      recordedBy: actorId,
      receiptNo,
      createdAt: at,
    },
  });
  const file = await tx.receiptFile.create({
    data: {
      schoolId,
      paymentId: payment.id,
      kind: "original",
      renderInput,
      logoKey: e.school.logoKey,
      createdAt: at,
    },
  });
  enqueueReceipt(tx, { schoolId, receiptFileId: file.id });
  await paymentMessage(tx, e, at, balancePaise, payment, origin);
  await audit(tx, who, "payment", payment.id, "create", undefined, {
    receiptNo,
    enrollmentId: e.id,
    amountPaise,
    mode,
    paidOn,
  });
  return {
    created: true,
    result: { paymentId: payment.id, receiptNo, enrollmentId: e.id, originalFileId: file.id },
  };
}

export async function voidPayment(tx: Tx, id: string, reason: string, who: Actor): Promise<Voided> {
  const { schoolId, at } = who;
  const { enrollmentId } = await tx.payment.findUniqueOrThrow({
    where: { id },
    select: { enrollmentId: true },
  });
  await lock(tx, enrollmentId);
  const p = await tx.payment.findUniqueOrThrow({ where: { id }, include: { receiptFiles: true } });
  if (p.status === "void") {
    const file = p.receiptFiles.find((f) => f.kind === "void");
    if (reason !== p.voidReason || !p.voidedAt || !file)
      throw new AppError(409, "PAYMENT_ALREADY_VOID", "This payment was already voided.");
    return { paymentId: p.id, voidFileId: file.id, voidedAt: p.voidedAt.toISOString() };
  }
  const original = p.receiptFiles.find((f) => f.kind === "original");
  const snapshot = receiptInputSchema.safeParse(original?.renderInput);
  await tx.payment.update({
    where: { id },
    data: { status: "void", voidReason: reason, voidedAt: at },
  });
  const file = await tx.receiptFile.create({
    data: {
      schoolId,
      paymentId: p.id,
      kind: "void",
      createdAt: at,
      renderInput: snapshot.data,
      logoKey: original?.logoKey,
    },
  });
  if (snapshot.success) enqueueReceipt(tx, { schoolId, receiptFileId: file.id });
  await skipDeliveries(tx, { relatedId: p.id }, "payment_voided");
  await tx.message.updateMany({
    where: { relatedType: "m5_payment", relatedId: p.id, status: "queued" },
    data: { status: "skipped", skipReason: "payment_voided" },
  });
  await audit(tx, who, "payment", p.id, "void", { status: "valid" }, { status: "void", reason });
  return { paymentId: p.id, voidFileId: file.id, voidedAt: at.toISOString() };
}
