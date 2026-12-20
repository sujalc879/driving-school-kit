import { freeSlots, type SlotQuery, type Tx } from "@ds/db";
import { addDays, istDate, istInstant, weekday } from "@ds/shared";
import { invalid, missing, type PageQuery, page, paging } from "../common.js";
export async function availability(tx: Tx, q: SlotQuery, at: Date) {
  if (q.startDate < istDate(at)) invalid("Choose today or a later start date");
  return freeSlots(tx, q, at);
}
type Query = PageQuery & { date: string; view: "day" | "week"; trainerId?: string };
export async function schedule(tx: Tx, q: Query) {
  if (q.trainerId)
    await tx.user.findUniqueOrThrow({
      where: { role: "trainer", id: q.trainerId },
      select: { id: true },
    });
  const week = q.view === "week";
  const first = week ? addDays(q.date, 1 - weekday(q.date)) : q.date;
  const rows = await tx.classSession.findMany({
    ...paging(q),
    where: {
      trainerId: q.trainerId,
      status: { not: "cancelled" },
      startsAt: { gte: istInstant(first), lt: istInstant(addDays(first, week ? 7 : 1)) },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      enrollmentId: true,
      trainerId: true,
      startsAt: true,
      endsAt: true,
      status: true,

      enrollment: { select: { student: { select: { id: true, name: true } } } },
    },
  });
  const trainers = await tx.user.findMany({
    where: { id: { in: rows.map((r) => r.trainerId) } },
    select: { id: true, name: true },
  });
  const names = new Map(trainers.map((t) => [t.id, t.name]));
  return page(
    rows.map(({ enrollment, startsAt, endsAt, status, ...data }) => {
      if (status === "cancelled") throw new Error("Unexpected cancellation");
      return {
        ...data,
        status,
        trainerName: names.get(data.trainerId) ?? missing(),
        studentId: enrollment.student.id,
        studentName: enrollment.student.name,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      };
    }),
    q.limit,
  );
}
