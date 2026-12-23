import { DatabaseError, generateSessions, type Tx } from "@ds/db";
import { type Admission, admittedSchema, receiptInputSchema } from "@ds/shared/contract";
import { enqueuePush } from "../../../plugins/after-commit.js";
import { type Actor, audit, invalid } from "../common.js";
import { paymentMessage } from "../payments/messages.js";
import { conflict, recordPayment, replayPayment } from "../payments/service.js";
import { availability } from "../schedule/service.js";
import { studentData } from "../students/service.js";

export async function lookup(
  tx: Tx,
  { clientRequestId, firstPayment, courseId, discountPaise }: Admission,
) {
  const prior = await tx.enrollment.findFirst({
    where: { clientRequestId },
    select: { id: true, studentId: true, courseId: true, discountPaise: true },
  });
  if (prior) {
    if (firstPayment) {
      if (prior.courseId !== courseId.toLowerCase() || prior.discountPaise !== discountPaise)
        conflict();
      if (
        !(await replayPayment(
          tx,
          { ...firstPayment, enrollmentId: prior.id, clientRequestId },
          "admission",
        ))
      )
        conflict();
    } else {
      const original = await tx.receiptFile.findFirst({
        where: { kind: "original", payment: { enrollmentId: prior.id, clientRequestId } },
        select: { renderInput: true },
      });
      if (receiptInputSchema.safeParse(original?.renderInput).data?.origin === "admission")
        conflict();
    }
    return { studentId: prior.studentId, enrollmentId: prior.id };
  }
  const retired = await tx.auditLog.findFirst({
    where: { entity: "admission_request", entityId: clientRequestId, action: "retire" },
    select: { after: true },
  });
  if (retired && firstPayment) conflict();
  return retired ? admittedSchema.parse(retired.after) : null;
}
export async function admit(tx: Tx, input: Admission, who: Actor) {
  const { clientRequestId, courseId, trainerId, discountPaise, startDate, slotStart } = input;
  const prior = await lookup(tx, input);
  if (prior) return { created: false, ids: prior };
  const data = studentData(input.student, who.at);
  const { schoolId, at, actorId } = who;
  if (await tx.student.findFirst({ where: { phoneE164: data.phoneE164 }, select: { id: true } }))
    throw new DatabaseError("ALREADY_EXISTS");
  const course = await tx.course.findUniqueOrThrow({
    where: { id: courseId, isActive: true },
    include: { lessons: { orderBy: { seq: "asc" }, select: { seq: true, title: true } } },
  });
  if (discountPaise > course.feePaise) invalid("Discount exceeds the course fee");
  if (!course.lessons.length) invalid("Add lessons to this course");
  const { slotStarts } = await availability(tx, input, at);
  if (!slotStarts.includes(slotStart)) throw new DatabaseError("SLOT_TAKEN");
  const { id: studentId } = await tx.student.create({ data: { schoolId, ...data, createdAt: at } });
  const enrollment = await tx.enrollment.create({
    data: {
      schoolId,
      studentId,
      trainerId,
      courseId,
      clientRequestId,
      feePaise: course.feePaise,
      discountPaise,
      slotStart: new Date(`1970-01-01T${slotStart}:00Z`),
      startDate: new Date(startDate),
      slotMinutes: course.classMinutes,
      lessonsTotal: course.lessons.length,
      createdAt: at,
    },
  });
  const enrollmentId = enrollment.id;
  await tx.enrollmentLesson.createMany({
    data: course.lessons.map((lesson) => ({ ...lesson, schoolId, enrollmentId })),
  });
  await audit(tx, who, "student", studentId, "create", undefined, {
    whatsappOptIn: data.whatsappOptIn,
    guardianConsent: !!data.guardianConsentAt,
  });
  const source = await audit(tx, who, "enrollment", enrollmentId, "create", undefined, {
    studentId,
    trainerId,
    courseId,
  });
  if (input.firstPayment)
    await recordPayment(
      tx,
      { ...input.firstPayment, enrollmentId, clientRequestId },
      who,
      "admission",
    );
  else await paymentMessage(tx, enrollment, at, enrollment.feePaise - enrollment.discountPaise);
  await generateSessions(tx, enrollmentId, "admission", actorId, at);
  await enqueuePush(tx, source, trainerId, "new_student");
  return { created: true, ids: { studentId, enrollmentId } };
}
