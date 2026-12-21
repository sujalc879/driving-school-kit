import {
  type ClassSession,
  calendar,
  closed,
  generateSessions,
  type Tx,
  trimBookings,
  updateClass,
} from "@ds/db";
import { istDate } from "@ds/shared";
import type { SessionIdentity } from "@ds/shared/contract";
import { AppError } from "../../plugins/errors.js";
import { type Actor, audit, missing } from "../owner/common.js";
import { lockEnrollment } from "../trainer/request.js";
import { assigned } from "../trainer/service.js";
import { skipUndone } from "./messages.js";
import { snapshot } from "./schema.js";

function conflictingClass(tx: Tx, row: ClassSession, trainerId: string) {
  return tx.classSession.findFirst({
    where: {
      id: { not: row.id },
      trainerId,
      status: { in: ["scheduled", "completed"] },
      startsAt: { lt: row.endsAt },
      endsAt: { gt: row.startsAt },
    },
    select: { id: true },
  });
}

async function reopen(tx: Tx, enrollmentId: string, who: Actor) {
  const transitions = await tx.auditLog.findMany({
    where: {
      entity: "lesson_tick",
      tickLesson: { enrollmentId },
      after: { path: ["courseCompleted"], equals: true },
    },
    orderBy: { at: "desc" },
  });
  // Another lesson can be undone and then re-ticked within the same millisecond.
  // Identify the unreversed transition independently of message delivery state.
  const reversed = await tx.auditLog.findMany({
    where: { entity: "completion_reversal", entityId: { in: transitions.map((t) => t.id) } },
    select: { entityId: true },
  });
  const transition =
    transitions.find((t) => !reversed.some((r) => r.entityId === t.id)) ?? missing();
  await audit(tx, who, "completion_reversal", transition.id, "undo", { enrollmentId });
  const { cancelled } = snapshot.parse(transition.after);
  await tx.enrollment.update({ where: { id: enrollmentId }, data: { status: "active" } });
  await audit(
    tx,
    who,
    "enrollment",
    enrollmentId,
    "update",
    { status: "completed" },
    { status: "active" },
  );
  const cal = await calendar(tx);
  for (const prior of cancelled) {
    const row = await tx.classSession.findUniqueOrThrow({
      where: { id: prior.id, enrollmentId, status: "cancelled", cancelCause: "course_completed" },
    });
    if (closed(cal, istDate(row.startsAt))) {
      await updateClass(tx, row, { cancelCause: "holiday", reason: "School closed" }, who);
      continue;
    }
    const clash = await conflictingClass(tx, row, row.trainerId);
    await updateClass(
      tx,
      row,
      { status: clash ? "needs_attention" : prior.status, cancelCause: null },
      who,
    );
  }
  await skipUndone(tx, transition.id, true);
}
export async function undoTick(
  tx: Tx,
  tickId: string,
  session: SessionIdentity,
  clock: () => Date,
) {
  const actorId = session.userId;
  const tick = await tx.auditLog.findUniqueOrThrow({
    where: { id: tickId, entity: "lesson_tick", actorId },
  });
  const { lessonId, enrollmentId, sessionId } = snapshot.parse(tick.after);
  const e = await lockEnrollment(tx, enrollmentId, session);
  // An owner can undo their own tick even if the completed class predates reassignment.
  const trainer = assigned(session) ?? null;
  await tx.$queryRaw`SELECT id FROM class_sessions WHERE enrollment_id=${enrollmentId}::uuid AND (${trainer}::uuid IS NULL OR trainer_id=${trainer}::uuid) ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM enrollment_lessons WHERE enrollment_id=${enrollmentId}::uuid AND id=${lessonId}::uuid FOR UPDATE`;
  const row = sessionId
    ? await tx.classSession.findUniqueOrThrow({
        where: { id: sessionId, enrollmentId, trainerId: assigned(session) },
      })
    : null;
  const lesson = await tx.enrollmentLesson.findUniqueOrThrow({
    where: { id: lessonId, enrollmentId },
  });
  const result = { lessonId, enrollmentId };
  if (lesson.activeTickId !== tickId) return result;
  if (lesson.completedBy !== actorId) missing();
  const at = clock(),
    who = { actorId, schoolId: e.schoolId, at };
  if (+at >= +tick.at + 60000)
    throw new AppError(409, "UNDO_EXPIRED", "The 60-second undo period has ended");
  if (e.status === "completed") await reopen(tx, enrollmentId, who);
  await tx.enrollmentLesson.update({
    where: { id: lessonId },
    data: { completedBy: null, completedAt: null, sessionId: null, activeTickId: null },
  });
  await audit(
    tx,
    who,
    "enrollment_lesson",
    lessonId,
    "undo",
    { tickId, sessionId },
    { completed: false },
  );
  if (
    row &&
    !(await tx.enrollmentLesson.count({
      where: { enrollmentId, sessionId, completedAt: { not: null } },
    }))
  ) {
    const unavailable = closed(await calendar(tx), istDate(row.startsAt));
    // Elapsed classes retain their instructor. A future booking follows the enrollment.
    const trainerId = row.startsAt < at ? row.trainerId : e.trainerId;
    const clash =
      trainerId !== row.trainerId && !unavailable && (await conflictingClass(tx, row, trainerId));
    await updateClass(
      tx,
      row,
      unavailable
        ? { status: "cancelled", cancelCause: "holiday", reason: "School closed" }
        : { trainerId, status: clash ? "needs_attention" : "scheduled" },
      who,
    );
  }
  await skipUndone(tx, tickId);
  await trimBookings(tx, enrollmentId, who);
  await generateSessions(tx, enrollmentId, "regenerate", actorId, at);
  return result;
}
