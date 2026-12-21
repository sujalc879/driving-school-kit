import { dateOnly, istDate, istInstant } from "@ds/shared";
import {
  type Book,
  calendar,
  candidates,
  closed,
  effectiveSlot,
  interval,
  pending,
  remainingBookings,
  scheduleInclude,
} from "./calendar.js";
import type { Tx } from "./client.js";
import { DatabaseError } from "./errors.js";
import { commitments, freeStarts } from "./free-slots.js";
import type { ClassSession } from "./index.js";
import { generateSessions } from "./schedule.js";

type Who = { actorId: string; at: Date };
type Search = { mode: "daily" | "move"; date: string };
type Change =
  | { action: "absent" }
  | { action: "cancel"; cause: "manual" | "trainer_unavailable"; reason: string }
  | { action: "move"; date: string; slotStart: string }
  | { action: "daily"; effectiveOn: string; slotStart: string };
const snapshot = (s: ClassSession) => ({
  trainerId: s.trainerId,
  status: s.status,
  startsAt: s.startsAt.toISOString(),
  cancelCause: s.cancelCause,
});
export async function updateClass(
  tx: Tx,
  s: ClassSession,
  data: Partial<
    Pick<
      ClassSession,
      "trainerId" | "status" | "startsAt" | "endsAt" | "reason" | "cancelCause" | "movedFrom"
    >
  >,
  who: Who,
) {
  const row = await tx.classSession.update({
    where: { id: s.id },
    data: { ...data, changedBy: who.actorId },
  });
  return tx.auditLog.create({
    data: {
      ...who,
      schoolId: s.schoolId,
      entity: "class_session",
      entityId: s.id,
      action: "update",
      before: snapshot(s),
      after: snapshot(row),
    },
  });
}
function surplusBookings(e: Book, at: Date, reserve: number) {
  const surplus = reserve - remainingBookings(e, at);
  if (surplus <= 0) return [];
  const tail = e.sessions
    .filter((s) => s.status === "scheduled" && s.startsAt >= at && s.generatedFor && !s.movedFrom)
    .sort((a, b) => +b.startsAt - +a.startsAt);
  return tail.length < surplus ? null : tail.slice(0, surplus);
}
export async function trimBookings(tx: Tx, id: string, who: Who, reserve = 0) {
  const e = await tx.enrollment.findUniqueOrThrow({ where: { id }, include: scheduleInclude });
  const tail = surplusBookings(e, who.at, reserve);
  if (!tail) throw new DatabaseError("SLOT_TAKEN");
  for (const row of tail)
    await updateClass(
      tx,
      row,
      { status: "cancelled", cancelCause: "holiday", reason: "Schedule window adjustment" },
      who,
    );
}
async function options(tx: Tx, s: ClassSession, { mode, date }: Search, at: Date) {
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id: s.enrollmentId, status: "active", trainerId: s.trainerId },
    include: scheduleInclude,
  });
  const cal = await calendar(tx);
  const empty = {
    dates: [],
    slotStarts: [] as string[],
    affected: [] as ClassSession[],
    priorSlot: null,
    reserve: 0,
  };
  if (date < istDate(at) || date < dateOnly(e.startDate) || (mode === "move" && closed(cal, date)))
    return empty;
  // A promoted clash or a class whose start already passed wasn't counted in
  // future bookings. Moving it must reserve one place without bumping an agreed move.
  const reserve = mode === "move" && (s.status === "needs_attention" || s.startsAt < at) ? 1 : 0;
  if (reserve && !surplusBookings(e, at, reserve)) return empty;
  const next = e.slotChanges
    .map((c) => dateOnly(c.effectiveOn))
    .filter((d) => d > date)
    .sort()[0];
  const applies = (d: string) => d >= date && (!next || d < next);
  const affected =
    mode === "move"
      ? [s]
      : e.sessions.filter(
          (r) =>
            r.status === "scheduled" &&
            r.generatedFor &&
            !r.movedFrom &&
            r.startsAt >= at &&
            applies(istDate(r.startsAt)),
        );
  const days = new Set(mode === "move" ? [date] : affected.map((r) => istDate(r.startsAt)));
  const busy = await commitments(tx, e.trainerId, at, e.id);
  const replacing = new Set(affected.map((row) => row.id));
  busy.push(
    ...e.sessions.filter((r) => !replacing.has(r.id) && (pending(r) || r.status === "completed")),
  );
  let left = remainingBookings(e, at) - reserve;
  // A later daily time can bring today back into scope even if the old start
  // elapsed. Existing rows still own their original dates, including absences.
  const from = mode === "daily" && date === istDate(at) ? istInstant(date) : at;
  for (const c of candidates(e, cal, from, true)) {
    if (left <= 0) break;
    if (c.row && pending(c.row)) continue;
    if (mode === "daily" && applies(c.day)) days.add(c.day);
    else busy.push(c);
    left--;
  }
  const dates = [...days].sort();
  const priorSlot = effectiveSlot(e.slotStart, e.slotChanges, date);
  return {
    dates,
    slotStarts: freeStarts(dates, e.slotMinutes, busy, at),
    affected,
    priorSlot,
    reserve,
  };
}
export async function rescheduleSlots(tx: Tx, source: string | ClassSession, q: Search, at: Date) {
  // Keep the original trainer identity when the caller already authorized a class.
  const s =
    typeof source === "string"
      ? await tx.classSession.findUniqueOrThrow({ where: { id: source } })
      : source;
  const { dates, slotStarts, priorSlot } = await options(tx, s, q, at);
  return q.mode === "daily" && priorSlot
    ? { dates, slotStarts, effectiveSlot: priorSlot }
    : { dates, slotStarts };
}
export async function changeSession(tx: Tx, id: string, input: Change, who: Who) {
  await tx.$queryRaw`SELECT id FROM schools FOR UPDATE`;
  const s = await tx.classSession.findUniqueOrThrow({
    where: {
      id,
      status: { in: ["scheduled", "needs_attention"] },
      enrollment: { status: "active" },
    },
    include: { enrollment: true },
  });
  const { schoolId, enrollmentId } = s;
  if (input.action === "absent" || input.action === "cancel") {
    await updateClass(
      tx,
      s,
      input.action === "absent"
        ? { status: "absent" }
        : { status: "cancelled", reason: input.reason, cancelCause: input.cause },
      who,
    );
  } else {
    const date = input.action === "move" ? input.date : input.effectiveOn;
    const { slotStarts, affected, priorSlot, reserve } = await options(
      tx,
      s,
      { mode: input.action, date },
      who.at,
    );
    if (!slotStarts.includes(input.slotStart)) throw new DatabaseError("SLOT_TAKEN");
    const span = (day: string) => interval(day, input.slotStart, s.enrollment.slotMinutes);
    if (input.action === "move") {
      if (reserve) await trimBookings(tx, enrollmentId, who, reserve);
      if (s.status === "scheduled" && +s.startsAt === +span(date).startsAt) return false;
      await updateClass(tx, s, { ...span(date), status: "scheduled", movedFrom: s.startsAt }, who);
    } else {
      if (input.slotStart === priorSlot) return false;
      const key = { schoolId, enrollmentId, effectiveOn: new Date(date) };
      const where = { schoolId_enrollmentId_effectiveOn: key };
      const prior = await tx.enrollmentSlotChange.findUnique({ where });
      const data = {
        changedBy: who.actorId,
        slotStart: new Date(`1970-01-01T${input.slotStart}:00Z`),
      };
      const slot = await tx.enrollmentSlotChange.upsert({
        where,
        create: { ...key, ...data },
        update: data,
      });
      await tx.auditLog.create({
        data: {
          schoolId,
          ...who,
          entity: "enrollment_slot_change",
          entityId: slot.id,
          action: prior ? "update" : "create",
          before: { slotStart: priorSlot },
          after: { slotStart: input.slotStart, effectiveOn: date },
        },
      });
      // Each replacement stays on its own local date and ends by midnight.
      for (const row of affected) await updateClass(tx, row, span(istDate(row.startsAt)), who);
    }
  }
  await generateSessions(tx, enrollmentId, "regenerate", who.actorId, who.at);
  return true;
}
