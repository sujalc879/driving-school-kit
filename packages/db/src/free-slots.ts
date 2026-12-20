import { istDate, workingDates } from "@ds/shared";
import {
  calendar,
  candidates,
  type Interval,
  interval,
  overlaps,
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
  const slotStarts: string[] = [];
  for (let m = 0; m + classMinutes <= 1440; m += 15) {
    const slot = [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, "0")).join(":");
    if (
      dates.every((day) => {
        const span = interval(day, slot, classMinutes);
        return span.startsAt >= at && !busy.some((other) => overlaps(span, other));
      })
    )
      slotStarts.push(slot);
  }
  return { dates, slotStarts };
}
