import { randomUUID } from "node:crypto";
import { type Tx, trimBookings, updateClass } from "@ds/db";
import type { SessionIdentity, Tick, TickResult } from "@ds/shared/contract";
import { AppError } from "../../plugins/errors.js";
import { audit, missing } from "../owner/common.js";
import { lockEnrollment, priorRequest } from "../trainer/request.js";
import { assigned, dayRange } from "../trainer/service.js";
import { recordMessages } from "./messages.js";
import { snapshot } from "./schema.js";

function receipt(
  tickId: string,
  completed: Date,
  server: Date,
  data: { lessonId: string; enrollmentId: string; courseCompleted: boolean },
): TickResult {
  const { lessonId, enrollmentId, courseCompleted } = data;
  return {
    tickId,
    lessonId,
    enrollmentId,
    completedAt: completed.toISOString(),
    serverNow: server.toISOString(),
    undoUntil: new Date(+completed + 60000).toISOString(),
    courseCompleted,
  };
}
export async function tickLesson(tx: Tx, input: Tick, session: SessionIdentity, clock: () => Date) {
  const { enrollmentId, lessonId, clientRequestId } = input;
  const e = await lockEnrollment(tx, enrollmentId, session);
  const { schoolId, trainerId } = e;
  const actorId = session.userId;
  const intent = JSON.stringify(input);
  const prior = await priorRequest(tx, clientRequestId, "lesson_tick", actorId, intent);
  if (prior) {
    const data = snapshot.parse(prior.after);
    if (data.sessionId)
      await tx.classSession.findUniqueOrThrow({
        where: { id: data.sessionId, enrollmentId, trainerId: assigned(session) },
        select: { id: true },
      });
    return { created: false, result: receipt(prior.id, prior.at, clock(), data) };
  }
  await tx.$queryRaw`SELECT id FROM class_sessions WHERE enrollment_id=${enrollmentId}::uuid AND trainer_id=${trainerId}::uuid ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM enrollment_lessons WHERE enrollment_id=${enrollmentId}::uuid AND id=${lessonId}::uuid FOR UPDATE`;
  const at = clock(),
    who = { schoolId, actorId, at };
  const lesson = await tx.enrollmentLesson.findUniqueOrThrow({
    where: { id: lessonId, enrollmentId },
  });
  if (lesson.completedAt)
    throw new AppError(409, "LESSON_ALREADY_TICKED", "This lesson is already complete");
  if (e.status !== "active") missing();
  const classes = await tx.classSession.findMany({
    where: {
      trainerId,
      enrollmentId,
      startsAt: dayRange(at),
      status: { in: ["scheduled", "completed"] },
    },
  });
  if (!input.sessionId && classes.length > 1)
    throw new AppError(409, "SESSION_SELECTION_REQUIRED", "Choose today's class");
  const selected = input.sessionId
    ? (classes.find((s) => s.id === input.sessionId) ?? missing())
    : classes[0];
  const sessionId = selected?.id ?? null;
  const second = selected
    ? selected.status === "completed"
    : await tx.enrollmentLesson.count({
        where: { enrollmentId, sessionId: null, completedAt: dayRange(at) },
      });
  if (second && !input.confirmSecond)
    throw new AppError(
      409,
      "SECOND_LESSON_CONFIRMATION_REQUIRED",
      "Record another lesson in this class?",
    );
  const done =
    1 + (await tx.enrollmentLesson.count({ where: { enrollmentId, completedAt: { not: null } } }));
  const courseCompleted = done === e.lessonsTotal;
  const tickId = randomUUID();
  if (selected?.status === "scheduled")
    await updateClass(tx, selected, { status: "completed" }, who);
  const later = courseCompleted
    ? await tx.classSession.findMany({
        where: {
          enrollmentId,
          startsAt: { gte: at },
          status: { in: ["scheduled", "needs_attention"] },
        },
      })
    : [];
  const after = snapshot.parse({
    enrollmentId,
    lessonId,
    sessionId,
    courseCompleted,
    cancelled: later.map(({ id, status }) => ({ id, status })),
  });
  await tx.auditLog.create({
    data: {
      ...who,
      id: tickId,
      entity: "lesson_tick",
      entityId: clientRequestId,
      action: session.role === "owner" ? "override" : "create",
      before: intent,
      after,
    },
  });
  await tx.enrollmentLesson.update({
    where: { id: lessonId },
    data: { completedBy: actorId, completedAt: at, sessionId, activeTickId: tickId },
  });
  await audit(
    tx,
    who,
    "enrollment_lesson",
    lessonId,
    "update",
    { completed: false },
    { tickId, sessionId, completed: true },
  );
  if (courseCompleted) {
    await tx.enrollment.update({ where: { id: enrollmentId }, data: { status: "completed" } });
    await audit(
      tx,
      who,
      "enrollment",
      enrollmentId,
      "update",
      { status: "active" },
      { status: "completed", tickId },
    );
    for (const row of later)
      await updateClass(tx, row, { status: "cancelled", cancelCause: "course_completed" }, who);
  } else await trimBookings(tx, enrollmentId, who);
  await recordMessages(tx, e, lesson.title, done, tickId, at);
  return { created: true, result: receipt(tickId, at, at, after) };
}
