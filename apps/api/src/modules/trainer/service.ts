import { effectiveSlot, generateSessions, type Tx } from "@ds/db";
import { addDays, istDate, istInstant } from "@ds/shared";
import type { SessionIdentity, StudentProgress } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { enqueuePush } from "../../plugins/after-commit.js";
import { missing, type PageQuery, paging } from "../owner/common.js";

export const assigned = (session: SessionIdentity) =>
  session.role === "trainer" ? session.userId : undefined;
export const visible = (session: SessionIdentity) => ({
  trainerId: assigned(session),
  student: { archivedAt: null },
  status: { in: ["active" as const, "completed" as const] },
});
export function dayRange(at: Date) {
  const day = istDate(at);
  return { gte: istInstant(day), lt: istInstant(addDays(day, 1)) };
}
async function context(tx: Tx, at: Date) {
  const school = await tx.school.findFirstOrThrow({
    select: { planStatus: true, planExpiresAt: true },
  });
  return {
    serverNow: at.toISOString(),
    readOnly: isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
  };
}
const fields = {
  id: true,
  studentId: true,
  lessonsTotal: true,
  slotStart: true,
  slotChanges: { select: { effectiveOn: true, slotStart: true } },
  student: { select: { name: true, phoneE164: true } },
  _count: { select: { lessons: { where: { completedAt: { not: null } } } } },
};
type ProgressRow = {
  id: string;
  studentId: string;
  lessonsTotal: number;
  slotStart: Date;
  slotChanges: Parameters<typeof effectiveSlot>[1];
  student: { name: string; phoneE164: string };
  _count: { lessons: number };
};
function progress(e: ProgressRow, at: Date): StudentProgress {
  return {
    enrollmentId: e.id,
    studentId: e.studentId,
    name: e.student.name,
    phone: e.student.phoneE164,
    slotStart: effectiveSlot(e.slotStart, e.slotChanges, istDate(at)),
    done: e._count.lessons,
    total: e.lessonsTotal,
  };
}
const times = { id: true, startsAt: true, endsAt: true, status: true };
function card(s: { id: string; startsAt: Date; endsAt: Date; status: string }, e: StudentProgress) {
  return {
    ...e,
    sessionId: s.id,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    status: s.status,
  };
}
const shown = ["scheduled", "completed", "absent"] as const;
const orderBy = [{ startsAt: "asc" as const }, { id: "asc" as const }];
export async function readToday(tx: Tx, q: PageQuery, session: SessionIdentity, clock: () => Date) {
  const at = clock();
  const where = {
    trainerId: session.userId,
    enrollment: visible(session),
    startsAt: dayRange(at),
    status: { in: [...shown] },
  };
  if (q.cursor)
    await tx.classSession.findUniqueOrThrow({
      where: { ...where, id: q.cursor },
      select: { id: true },
    });
  const rows = await tx.classSession.findMany({
    where,
    orderBy,
    ...paging(q),
    select: { ...times, enrollment: { select: fields } },
  });
  return {
    ...(await context(tx, at)),
    day: istDate(at),
    items: rows.slice(0, q.limit).map((s) => card(s, progress(s.enrollment, at))),
    nextCursor: rows.length > q.limit ? (rows[q.limit - 1]?.id ?? null) : null,
  };
}
export async function myStudents(
  tx: Tx,
  q: PageQuery,
  session: SessionIdentity,
  clock: () => Date,
) {
  const at = clock();
  const rows = await tx.enrollment.findMany({
    where: { ...visible(session), status: "active" },
    select: fields,
  });
  const sorted = rows
    .map((e) => progress(e, at))
    .sort(
      (a, b) =>
        a.slotStart.localeCompare(b.slotStart) ||
        a.name.localeCompare(b.name) ||
        a.enrollmentId.localeCompare(b.enrollmentId),
    );
  const start = q.cursor ? sorted.findIndex((e) => e.enrollmentId === q.cursor) + 1 : 0;
  if (q.cursor && !start) missing();
  const items = sorted.slice(start, start + q.limit);
  return {
    items,
    nextCursor: start + q.limit < sorted.length ? (items.at(-1)?.enrollmentId ?? null) : null,
  };
}
export async function readChecklist(
  tx: Tx,
  id: string,
  session: SessionIdentity,
  clock: () => Date,
) {
  const at = clock();
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id, ...visible(session) },
    select: {
      ...fields,
      status: true,
      lessons: {
        orderBy: { seq: "asc" },
        select: {
          id: true,
          seq: true,
          title: true,
          completedAt: true,
          completedBy: true,
          activeTickId: true,
        },
      },
      sessions: {
        where: {
          trainerId: assigned(session),
          startsAt: { gte: dayRange(at).gte },
          status: { in: [...shown] },
        },
        orderBy,
        select: times,
      },
    },
  });
  const p = progress(e, at);
  return {
    ...p,
    ...(await context(tx, at)),
    status: String(e.status),
    sessions: e.sessions.map((s) => card(s, p)),
    lessons: e.lessons.map((l) => {
      const until = l.completedAt ? +l.completedAt + 60000 : 0;
      return {
        id: l.id,
        seq: l.seq,
        title: l.title,
        completedAt: l.completedAt?.toISOString() ?? null,
        undo:
          l.activeTickId && l.completedBy === session.userId && +at < until
            ? { tickId: l.activeTickId, undoUntil: new Date(until).toISOString() }
            : null,
      };
    }),
  };
}
export async function listAttention(
  tx: Tx,
  q: PageQuery,
  session: SessionIdentity,
  clock: () => Date,
) {
  const at = clock();
  const where = {
    status: "needs_attention" as const,
    enrollment: { ...visible(session), status: "active" as const },
  };
  if (q.cursor)
    await tx.classSession.findUniqueOrThrow({
      where: { ...where, id: q.cursor },
      select: { id: true },
    });
  const rows = await tx.classSession.findMany({
    where,
    orderBy,
    ...paging(q),
    select: {
      ...times,
      trainerId: true,
      trainer: { select: { name: true } },
      enrollment: { select: fields },
    },
  });
  return {
    items: rows.slice(0, q.limit).map((s) => ({
      ...card(s, progress(s.enrollment, at)),
      trainerId: s.trainerId,
      trainerName: s.trainer.name,
    })),
    nextCursor: rows.length > q.limit ? (rows[q.limit - 1]?.id ?? null) : null,
  };
}
export async function regenerate(tx: Tx, id: string, session: SessionIdentity, clock: () => Date) {
  const enrollment = await tx.enrollment.findUniqueOrThrow({
    where: { id, ...visible(session), status: "active", trainer: { isActive: true } },
    select: { schoolId: true, trainerId: true },
  });
  const at = clock();
  const result = await generateSessions(tx, id, "regenerate", session.userId, at);
  if (result.scheduled || result.needsAttention) {
    const log = await tx.auditLog.create({
      data: {
        schoolId: enrollment.schoolId,
        actorId: session.userId,
        at,
        entity: "enrollment",
        entityId: id,
        action: "regenerate",
        after: result,
      },
    });
    await enqueuePush(tx, log.id, enrollment.trainerId, "schedule_changed");
  }
  return result;
}
