import { randomUUID } from "node:crypto";
import { istDate } from "@ds/shared";
import {
  type Book,
  type Calendar,
  calendar,
  candidates,
  closed,
  type Interval,
  overlaps,
  pending,
  remainingBookings,
  reopenable,
  scheduleInclude,
} from "./calendar.js";
import type { Tx } from "./client.js";
import { DatabaseError } from "./errors.js";
import type { ClassSession } from "./index.js";

export type GenerationResult = { scheduled: number; needsAttention: number };
type Context = { actorId: string | null; at: Date };
type Mode = "admission" | "regenerate";
async function lock(tx: Tx, id?: string) {
  await tx.$queryRaw`SELECT id FROM schools FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM enrollments WHERE (${id ?? null}::uuid IS NULL OR id=${id ?? null}::uuid) AND status='active' ORDER BY id FOR UPDATE`;
}
function event(s: ClassSession, who: Context, action: string, before?: ClassSession) {
  return {
    ...who,
    schoolId: s.schoolId,
    entity: "class_session",
    entityId: s.id,
    action,
    before: before ? { status: before.status } : undefined,
    after: { status: s.status, cancelCause: s.cancelCause },
  };
}
async function reserve(
  tx: Tx,
  books: Book[],
  cal: Calendar,
  mode: Mode,
  who: Context,
  affected?: Set<string>,
): Promise<GenerationResult> {
  const { at, actorId } = who;
  const result = { scheduled: 0, needsAttention: 0 };
  const busy = new Map<string, Interval[]>();
  const booked = await tx.classSession.findMany({
    where: {
      trainerId: { in: [...new Set(books.map((e) => e.trainerId))] },
      endsAt: { gt: at },
      status: { in: ["scheduled", "completed"] },
    },
    select: { trainerId: true, startsAt: true, endsAt: true },
  });
  for (const row of booked) {
    const list = busy.get(row.trainerId) ?? [];
    list.push(row);
    busy.set(row.trainerId, list);
  }
  const inserts: ClassSession[] = [],
    logs: ReturnType<typeof event>[] = [];
  for (const e of books) {
    let free = remainingBookings(e, at);
    if (free <= 0) continue;
    const moved = e.sessions
      .filter(
        (s) =>
          s.movedFrom && reopenable(s) && s.startsAt >= at && !closed(cal, istDate(s.startsAt)),
      )
      .map((row) => ({ row, day: null, startsAt: row.startsAt, endsAt: row.endsAt }));
    const openings = candidates(e, cal, at).filter((c) => !c.row || reopenable(c.row));
    for (const { day, row, startsAt, endsAt } of [...moved, ...openings]) {
      if (free === 0) break;
      const spans = busy.get(e.trainerId) ?? [];
      const clash = spans.some((other) => overlaps(other, { startsAt, endsAt }));
      if (clash && mode === "admission") throw new DatabaseError("SLOT_TAKEN");
      const data = {
        trainerId: e.trainerId,
        startsAt,
        endsAt,
        status: clash ? ("needs_attention" as const) : ("scheduled" as const),
        cancelCause: null,
        reason: null,
        changedBy: actorId,
      };
      if (clash) result.needsAttention++;
      else {
        free--;
        result.scheduled++;
        spans.push({ startsAt, endsAt });
        busy.set(e.trainerId, spans);
      }
      if (row) {
        const restored = await tx.classSession.update({ where: { id: row.id }, data });
        affected?.add(restored.trainerId);
        logs.push(event(restored, who, "update", row));
      } else if (day) {
        const created = {
          ...data,
          id: randomUUID(),
          schoolId: e.schoolId,
          enrollmentId: e.id,
          generatedFor: new Date(day),
          movedFrom: null,
          createdAt: at,
        };
        inserts.push(created);
        affected?.add(created.trainerId);
        logs.push(event(created, who, "create"));
      }
    }
  }
  if (inserts.length) await tx.classSession.createMany({ data: inserts });
  if (logs.length) await tx.auditLog.createMany({ data: logs });
  return result;
}
export async function generateSessions(
  tx: Tx,
  enrollmentId: string,
  mode: Mode,
  actorId: string | null,
  at: Date,
): Promise<GenerationResult> {
  await lock(tx, enrollmentId);
  const book = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    include: scheduleInclude,
  });
  if (book.status !== "active") return { scheduled: 0, needsAttention: 0 };
  return reserve(tx, [book], await calendar(tx), mode, { actorId, at });
}
// Release all obsolete bookings before any enrollment competes for a newly opened date.
export async function reconcileCalendar(tx: Tx, actorId: string, at: Date): Promise<string[]> {
  await lock(tx);
  const cal = await calendar(tx);
  const books = await tx.enrollment.findMany({
    where: { status: "active" },
    orderBy: { id: "asc" },
    include: scheduleInclude,
  });
  const logs: ReturnType<typeof event>[] = [];
  const groups = new Map<string, string[]>();
  const affected = new Set<string>();
  function cancel(row: ClassSession, reason: string) {
    affected.add(row.trainerId);
    const ids = groups.get(reason) ?? [];
    ids.push(row.id);
    groups.set(reason, ids);
    const before = { ...row };
    row.status = "cancelled";
    row.cancelCause = "holiday";
    row.reason = reason;
    logs.push(event(row, { actorId, at }, "update", before));
  }
  for (const e of books) {
    for (const row of e.sessions) {
      const day = istDate(row.startsAt);
      if (row.startsAt >= at && pending(row) && closed(cal, day))
        cancel(row, cal.holidays.includes(day) ? "School holiday" : "Closed weekday");
    }
    const pinned = e.sessions.filter(
      (s) =>
        s.startsAt >= at &&
        ((s.movedFrom &&
          (s.status === "scheduled" || reopenable(s)) &&
          !closed(cal, istDate(s.startsAt))) ||
          (!s.generatedFor && s.status === "scheduled")),
    );
    const cap = Math.max(0, e.lessonsTotal - e._count.lessons - pinned.length);
    const keep = new Set(
      candidates(e, cal, at)
        .filter((c) => c.row?.status !== "needs_attention")
        .slice(0, cap)
        .map((c) => c.row?.id),
    );
    for (const row of e.sessions) {
      if (
        row.status === "scheduled" &&
        row.startsAt >= at &&
        row.generatedFor &&
        !row.movedFrom &&
        !keep.has(row.id)
      )
        cancel(row, "Schedule window adjustment");
    }
  }
  for (const [reason, ids] of groups)
    await tx.classSession.updateMany({
      where: { id: { in: ids } },
      data: { status: "cancelled", cancelCause: "holiday", reason, changedBy: actorId },
    });
  if (logs.length) await tx.auditLog.createMany({ data: logs });
  await reserve(tx, books, cal, "regenerate", { actorId, at }, affected);
  return [...affected];
}
