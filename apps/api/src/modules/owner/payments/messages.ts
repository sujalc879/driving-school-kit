import type { Enrollment, Payment, Tx } from "@ds/db";
import { dateOnly, formatDate, formatINR, formatSlot } from "@ds/shared";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { skipReason } from "../../messages/gate.js";

export async function paymentMessage(
  tx: Tx,
  e: Enrollment,
  at: Date,
  balance: number,
  payment?: Payment,
  origin: "admission" | "payment" = "admission",
) {
  const { schoolId, studentId } = e;
  const student = await tx.student.findUniqueOrThrow({ where: { id: studentId } });
  const school = await tx.school.findUniqueOrThrow({
    where: { id: schoolId },
    include: { whatsappAccount: { select: { status: true } } },
  });
  const reason = skipReason(
    student,
    e.createdAt,
    school.whatsappAccount?.status === "connected",
    !isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
  );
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
  if (payment)
    Object.assign(params, {
      amount: formatINR(payment.amountPaise),
      mode: payment.mode,
      receipt_no: payment.receiptNo,
    });
  await tx.message.create({
    data: {
      schoolId,
      studentId,
      direction: "out",
      kind: "template",
      templateName: payment
        ? origin === "admission"
          ? "admission_receipt"
          : "payment_receipt"
        : "admission_welcome",
      params,
      relatedType: payment ? "m5_payment" : "m5_admission",
      relatedId: payment?.id ?? e.id,
      idempotencyKey: payment ? `receipt:${payment.id}` : `admission_welcome:${e.id}`,
      status: reason ? "skipped" : "queued",
      skipReason: reason,
      createdAt: at,
      sendAfter: at,
    },
  });
}
