import { commitments, DatabaseError, generateSessions, type Tx, updateClass } from "@ds/db";
import { enqueuePush } from "../../../plugins/after-commit.js";
import { type Actor, audit } from "../common.js";

export async function reassign(tx: Tx, enrollmentId: string, trainerId: string, who: Actor) {
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId, status: "active" },
    include: { _count: { select: { lessons: { where: { completedAt: { not: null } } } } } },
  });
  await tx.user.findUniqueOrThrow({
    where: { id: trainerId, role: "trainer", isActive: true },
    select: { id: true },
  });
  if (e.trainerId === trainerId) return { enrollmentId, trainerId };
  const sessions = await tx.classSession.findMany({
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    where: {
      enrollmentId,
      startsAt: { gte: who.at },
      status: { in: ["scheduled", "needs_attention"] },
    },
  });
  const busy = await commitments(tx, trainerId, who.at, enrollmentId);
  function assertFree(start: Date, end: Date) {
    if (busy.some((b) => b.startsAt < end && start < b.endsAt))
      throw new DatabaseError("SLOT_TAKEN");
  }
  for (const s of sessions) assertFree(s.startsAt, s.endsAt);
  // Past classes retain their trainer. A stale clash would become impossible
  // to resolve once the enrollment belongs to someone else.
  const elapsed = await tx.classSession.findMany({
    where: { enrollmentId, startsAt: { lt: who.at }, status: "needs_attention" },
  });
  for (const row of elapsed)
    await updateClass(
      tx,
      row,
      {
        status: "cancelled",
        cancelCause: "manual",
        reason: "Unresolved clash before reassignment",
      },
      who,
    );
  await tx.enrollment.update({ where: { id: enrollmentId }, data: { trainerId } });
  const source = await audit(
    tx,
    who,
    "enrollment",
    enrollmentId,
    "update",
    { trainerId: e.trainerId },
    { trainerId },
  );
  let capacity =
    e.lessonsTotal - e._count.lessons - sessions.filter((s) => s.status === "scheduled").length;
  for (const s of sessions) {
    // Move unresolved markers too. Never promote one past the remaining lesson count.
    const status = s.status === "scheduled" || capacity > 0 ? "scheduled" : "needs_attention";
    if (s.status === "needs_attention" && status === "scheduled") capacity--;
    await tx.classSession.update({
      where: { id: s.id },
      data: { trainerId, status, changedBy: who.actorId },
    });
    await audit(
      tx,
      who,
      "class_session",
      s.id,
      "update",
      { trainerId: s.trainerId, status: s.status },
      { trainerId, status },
    );
  }
  await generateSessions(tx, enrollmentId, "admission", who.actorId, who.at);
  const current = await tx.classSession.findMany({
    where: { enrollmentId, startsAt: { gte: who.at }, status: "scheduled" },
  });
  for (const s of current) assertFree(s.startsAt, s.endsAt);
  await enqueuePush(tx, source, e.trainerId, "schedule_changed");
  await enqueuePush(tx, source, trainerId, "new_student");
  return { enrollmentId, trainerId };
}
export async function remove(tx: Tx, id: string, who: Actor) {
  await tx.$queryRaw`SELECT id FROM students WHERE id=${id}::uuid FOR UPDATE`;
  const s = await tx.student.findUniqueOrThrow({
    where: { id },
    include: {
      enrollments: { include: { sessions: true, _count: { select: { payments: true } } } },
    },
  });
  const archive = s.enrollments.some((e) => e._count.payments > 0);
  if (s.archivedAt) return { outcome: "archived" as const };
  for (const e of s.enrollments) {
    if (archive && e.status !== "active") continue;
    // The cascade removes the enrollment's replay key. Keep only the original response IDs.
    if (!archive)
      await audit(tx, who, "admission_request", e.clientRequestId, "retire", undefined, {
        studentId: id,
        enrollmentId: e.id,
      });
    for (const session of e.sessions) {
      if (archive) {
        if (
          session.startsAt < who.at ||
          !(session.status === "scheduled" || session.status === "needs_attention")
        )
          continue;
        await tx.classSession.update({
          where: { id: session.id },
          data: {
            status: "cancelled",
            cancelCause: "manual",
            reason: "Student archived",
            changedBy: who.actorId,
          },
        });
      }
      await audit(
        tx,
        who,
        "class_session",
        session.id,
        archive ? "update" : "delete",
        { status: session.status },
        archive ? { status: "cancelled" } : undefined,
      );
    }
    if (archive) await tx.enrollment.update({ where: { id: e.id }, data: { status: "cancelled" } });
    await audit(
      tx,
      who,
      "enrollment",
      e.id,
      archive ? "update" : "delete",
      { status: e.status },
      archive ? { status: "cancelled" } : undefined,
    );
  }
  if (archive) await tx.student.update({ where: { id }, data: { archivedAt: who.at } });
  else await tx.student.delete({ where: { id } });
  await audit(
    tx,
    who,
    "student",
    id,
    archive ? "update" : "delete",
    undefined,
    archive ? { archived: true } : undefined,
  );
  return { outcome: archive ? ("archived" as const) : ("deleted" as const) };
}
