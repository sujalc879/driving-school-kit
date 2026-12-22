import { addDays, dateOnly, istDate, istInstant, weekday, workingDates } from "@ds/shared";
import type { Tx } from "./client.js";
import type { ClassSession, Enrollment } from "./index.js";

export type Calendar = { weekdays: number[]; holidays: string[] };
export async function calendar(tx: Tx): Promise<Calendar> {
  const { workingDays } = await tx.school.findFirstOrThrow({ select: { workingDays: true } });
  const holidays = await tx.schoolHoliday.findMany({ select: { date: true } });
  return { weekdays: workingDays, holidays: holidays.map((h) => dateOnly(h.date)) };
}
export const closed = (cal: Calendar, day: string) =>
  !cal.weekdays.includes(weekday(day)) || cal.holidays.includes(day);
export function interval(day: string, slot: string, minutes: number) {
  const startsAt = istInstant(day, slot);
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60000) };
}
export type Interval = ReturnType<typeof interval>;
export const overlaps = (a: Interval, b: Interval) =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;
type SlotChange = { effectiveOn: Date; slotStart: Date };
export function effectiveSlot(base: Date, changes: readonly SlotChange[], day: string) {
  let latest: SlotChange | undefined;
  for (const c of changes)
    if (dateOnly(c.effectiveOn) <= day && (!latest || latest.effectiveOn < c.effectiveOn))
      latest = c;
  return (latest?.slotStart ?? base).toISOString().slice(11, 16);
}
export type Book = Enrollment & {
  slotChanges: SlotChange[];
  sessions: ClassSession[];
  _count: { lessons: number };
};
export const scheduleInclude = {
  sessions: true,
  slotChanges: true,
  _count: { select: { lessons: { where: { completedAt: { not: null } } } } },
};
export function remainingBookings(e: Book, at: Date) {
  return (
    e.lessonsTotal -
    e._count.lessons -
    e.sessions.filter((s) => s.status === "scheduled" && s.startsAt >= at).length
  );
}
export const pending = (s: ClassSession) =>
  s.status === "scheduled" || s.status === "needs_attention";
export const reopenable = (s: ClassSession) =>
  s.status === "cancelled" && s.cancelCause === "holiday";
export function candidates(e: Book, cal: Calendar, at: Date, project = false) {
  const today = istDate(at),
    slot = effectiveSlot(e.slotStart, e.slotChanges, today);
  const earliest = istInstant(today, slot) < at ? addDays(today, 1) : today;
  const start = dateOnly(e.startDate);
  const remaining = e.lessonsTotal - e._count.lessons;
  const byDay = new Map(
    e.sessions.flatMap((s) => (s.generatedFor ? [[dateOnly(s.generatedFor), s] as const] : [])),
  );
  // Project beyond the rolling window for a later admission. Allow for skipped originals.
  const days = workingDates(
    start.localeCompare(earliest) > 0 ? start : earliest,
    cal.weekdays,
    cal.holidays,
    project ? remaining + byDay.size : 7,
  );
  return days.flatMap((day) => {
    const row = byDay.get(day);
    if (row && (row.movedFrom || (!pending(row) && !reopenable(row)))) return [];
    return [
      { day, row, ...interval(day, effectiveSlot(e.slotStart, e.slotChanges, day), e.slotMinutes) },
    ];
  });
}
