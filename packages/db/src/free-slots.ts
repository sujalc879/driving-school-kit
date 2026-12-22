import { istDate, workingDates } from "@ds/shared";
import {
  calendar,
  candidates,
  type Interval,
  interval,
  pending,
  remainingBookings,
  scheduleInclude,
} from "./calendar.js";
import type { Tx } from "./client.js";

export type SlotQuery = { trainerId: string; courseId: string; startDate: string };
export async function commitments(
  tx: Tx,
  trainerId: string,
  at: Date,
  exclude?: string,
): Promise<Interval[]> {
  const busy = await tx.$queryRaw<Interval[]>`
 SELECT starts_at AS "startsAt", ends_at AS "endsAt" FROM class_sessions
 WHERE trainer_id=${trainerId}::uuid AND ends_at>${at}
 AND status IN ('scheduled','completed','needs_attention')
 AND enrollment_id IS DISTINCT FROM ${exclude ?? null}::uuid`;
  const cal = await calendar(tx);
  const active = await tx.enrollment.findMany({
    where: { trainerId, status: "active", id: exclude ? { not: exclude } : undefined },
    include: scheduleInclude,
  });
  for (const e of active) {
    let left = remainingBookings(e, at);
    if (left <= 0) continue;
    for (const candidate of candidates(e, cal, at, true)) {
      if (candidate.row && pending(candidate.row)) continue;
      busy.push(candidate);
      if (--left === 0) break;
    }
  }
  return busy;
}
// Intersect the available quarter hours across all requested days. Walking dates and
// starts in order lets each busy interval be considered once, even for a long course.
export function freeStarts(dates: string[], minutes: number, busy: Interval[], at: Date) {
  if (!dates.length) return [];
  let slots: string[] = [];
  for (let m = 0; m + minutes <= 1440; m += 15)
    slots.push([Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, "0")).join(":"));
  const spans = busy.toSorted((a, b) => +a.startsAt - +b.startsAt);
  let cursor = 0;
  let freeAt = at;
  for (const day of dates.toSorted()) {
    slots = slots.filter((slot) => {
      const { startsAt, endsAt } = interval(day, slot, minutes);
      let next = spans[cursor];
      while (next && next.startsAt < endsAt) {
        if (next.endsAt > freeAt) freeAt = next.endsAt;
        next = spans[++cursor];
      }
      return startsAt >= freeAt;
    });
    if (!slots.length) break;
  }
  return slots;
}
export async function freeSlots(tx: Tx, { trainerId, courseId, startDate }: SlotQuery, at: Date) {
  await tx.user.findUniqueOrThrow({
    where: { id: trainerId, role: "trainer", isActive: true },
    select: { id: true },
  });
  const { classMinutes, _count } = await tx.course.findUniqueOrThrow({
    where: { id: courseId, isActive: true },
    select: { classMinutes: true, _count: { select: { lessons: true } } },
  });
  if (!_count.lessons || startDate < istDate(at)) return { dates: [], slotStarts: [] as string[] };
  const cal = await calendar(tx);
  const dates = workingDates(startDate, cal.weekdays, cal.holidays, Math.min(7, _count.lessons));
  const busy = await commitments(tx, trainerId, at);
  return { dates, slotStarts: freeStarts(dates, classMinutes, busy, at) };
}
