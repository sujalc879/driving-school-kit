import type { Enrollment, Student, Tx } from "@ds/db";
import { dateOnly, formatINR, isMinor, istDate } from "@ds/shared";
import { isSchoolReadOnly } from "@ds/shared/schools";

export function skipReason(
  student: Student,
  admission: Date,
  connected: boolean,
  writable: boolean,
) {
  if (!writable) return "school_read_only";
  if (student.optedOutAt) return "opted_out";
  if (!student.whatsappOptIn) return "no_opt_in";
  if (
    isMinor(dateOnly(student.dob), istDate(admission)) &&
    !(student.guardianName && student.guardianPhoneE164 && student.guardianConsentAt)
  )
    return "guardian_consent_required";
  return connected ? null : "whatsapp_not_connected";
}
export async function recordMessages(
  tx: Tx,
  e: Enrollment,
  lessonTitle: string,
  done: number,
  tickId: string,
  at: Date,
) {
  const { schoolId, studentId, lessonsTotal: total } = e;
  const student = await tx.student.findUniqueOrThrow({ where: { id: studentId } });
  const school = await tx.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: {
      planStatus: true,
      planExpiresAt: true,
      whatsappAccount: { select: { status: true } },
    },
  });
  const reason = skipReason(
    student,
    e.createdAt,
    school.whatsappAccount?.status === "connected",
    !isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
  );
  const row = {
    schoolId,
    studentId,
    direction: "out" as const,
    kind: "template" as const,
    relatedType: "m4_tick",
    relatedId: tickId,
    sendAfter: new Date(+at + 60000),
    createdAt: at,
    status: reason ? ("skipped" as const) : ("queued" as const),
    skipReason: reason,
  };
  await tx.message.create({
    data: {
      ...row,
      idempotencyKey: `lesson:${tickId}`,
      templateName: "lesson_completed",
      params: {
        student: student.name,
        done,
        total,
        lesson_title: lessonTitle,
        remaining: total - done,
      },
    },
  });
  if (done !== total) return;
  const paid = await tx.payment.aggregate({
    where: { enrollmentId: e.id, status: "valid" },
    _sum: { amountPaise: true },
  });
  const remaining = e.feePaise - e.discountPaise - (paid._sum.amountPaise ?? 0);
  await tx.message.create({
    data: {
      ...row,
      idempotencyKey: `course_completed:${tickId}`,
      templateName: "course_completed",
      params: {
        student: student.name,
        total,
        fee_status: remaining > 0 ? `${formatINR(remaining)} outstanding` : "Paid in full",
      },
    },
  });
}
export async function skipUndone(tx: Tx, tickId: string, courseOnly = false) {
  await tx.message.updateMany({
    where: {
      relatedType: "m4_tick",
      relatedId: tickId,
      templateName: courseOnly ? "course_completed" : undefined,
    },
    data: { status: "skipped", skipReason: "undone" },
  });
}
