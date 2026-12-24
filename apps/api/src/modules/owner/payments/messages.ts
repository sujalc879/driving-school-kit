import type { Enrollment, Payment, Tx } from "@ds/db";
import { dateOnly, formatDate, formatINR, formatSlot } from "@ds/shared";
import { recordDelivery } from "../../messages/delivery.js";

/** Tell the student about an admission or a payment, with the figures recorded at that time. */
export async function paymentMessage(
  tx: Tx,
  e: Enrollment,
  at: Date,
  balance: number,
  payment?: Payment,
  origin: "admission" | "payment" = "admission",
) {
  const student = await tx.student.findUniqueOrThrow({
    where: { id: e.studentId },
    select: { name: true },
  });
  const params: Record<string, string> = { student: student.name, balance: formatINR(balance) };
  if (origin === "admission") {
    const trainer = await tx.user.findUniqueOrThrow({ where: { id: e.trainerId } });
    const course = await tx.course.findUniqueOrThrow({ where: { id: e.courseId } });
    Object.assign(params, {
      course: course.name,
      slot_time: formatSlot(e.slotStart.toISOString().slice(11, 16)),
      start_date: formatDate(dateOnly(e.startDate)),
      trainer: trainer.name,
    });
  } else {
    const fee = e.feePaise - e.discountPaise;
    Object.assign(params, { paid: formatINR(fee - balance), fee: formatINR(fee) });
  }
  if (!payment)
    return recordDelivery(tx, e, {
      at,
      params,
      templateName: "admission_welcome",
      relatedType: "m7_admission",
      relatedId: e.id,
      idempotencyKey: `admission_welcome:${e.id}`,
    });
  Object.assign(params, {
    amount: formatINR(payment.amountPaise),
    mode: payment.mode,
    receipt_no: payment.receiptNo,
  });
  return recordDelivery(tx, e, {
    at,
    params,
    templateName: origin === "admission" ? "admission_receipt" : "payment_receipt",
    relatedType: "m7_payment",
    relatedId: payment.id,
    idempotencyKey: `receipt:${payment.id}`,
    waitForFile: true,
  });
}
