import { type Enrollment, feeStatus, skipDeliveries, type Tx } from "@ds/db";
import { recordDelivery } from "../messages/delivery.js";

/** Tell the student about a lesson once Undo has ended. The last one also ends the course. */
export async function recordMessages(
  tx: Tx,
  e: Enrollment,
  lessonTitle: string,
  done: number,
  tickId: string,
  at: Date,
) {
  const { lessonsTotal: total } = e;
  const { name: student } = await tx.student.findUniqueOrThrow({
    where: { id: e.studentId },
    select: { name: true },
  });
  const event = { at, relatedType: "m7_tick", relatedId: tickId, delayMs: 60_000 } as const;
  await recordDelivery(tx, e, {
    ...event,
    idempotencyKey: `lesson:${tickId}`,
    templateName: "lesson_completed",
    params: { student, done, total, lesson_title: lessonTitle, remaining: total - done },
  });
  if (done !== total) return;
  await recordDelivery(tx, e, {
    ...event,
    idempotencyKey: `course_completed:${tickId}`,
    templateName: "course_completed",
    params: { student, total, fee_status: await feeStatus(tx, e) },
  });
}

export async function skipUndone(tx: Tx, tickId: string, courseOnly = false) {
  const templateName = courseOnly ? "course_completed" : undefined;
  await skipDeliveries(tx, { relatedId: tickId, templateName }, "undone");
  // A tick from just before delivery was enabled can still be undone. Its row was never sent.
  await tx.message.updateMany({
    where: { relatedType: "m4_tick", relatedId: tickId, templateName },
    data: { status: "skipped", skipReason: "undone" },
  });
}
