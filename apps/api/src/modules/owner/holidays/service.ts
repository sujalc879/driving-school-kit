import { reconcileCalendar, type SchoolHoliday, type Tx } from "@ds/db";
import { dateOnly, istDate } from "@ds/shared";
import { enqueuePush } from "../../../plugins/after-commit.js";
import { type Actor, audit, invalid, type PageQuery, page, paging } from "../common.js";

function view({ id, date, reason }: SchoolHoliday) {
  return { id, date: dateOnly(date), reason };
}
export async function list(tx: Tx, q: PageQuery) {
  return page(
    (await tx.schoolHoliday.findMany({ ...paging(q), orderBy: { date: "asc" } })).map(view),
    q.limit,
  );
}
export async function create(tx: Tx, input: { date: string; reason: string }, who: Actor) {
  if (input.date < istDate(who.at)) invalid("Choose today or a future holiday");
  const holiday = await tx.schoolHoliday.create({
    data: { schoolId: who.schoolId, date: new Date(input.date), reason: input.reason },
  });
  const source = await audit(tx, who, "school_holiday", holiday.id, "create", undefined, {
    date: input.date,
  });
  const affected = await reconcileCalendar(tx, who.actorId, who.at);
  await enqueuePush(tx, source, affected, "schedule_changed");
  return view(holiday);
}
export async function update(tx: Tx, id: string, reason: string, who: Actor) {
  const holiday = await tx.schoolHoliday.update({ where: { id }, data: { reason } });
  await audit(tx, who, "school_holiday", id, "update", undefined, { fields: ["reason"] });
  return view(holiday);
}
export async function remove(tx: Tx, id: string, who: Actor) {
  const h = await tx.schoolHoliday.delete({ where: { id } });
  const source = await audit(tx, who, "school_holiday", id, "delete", { date: dateOnly(h.date) });
  if (dateOnly(h.date) >= istDate(who.at)) {
    const affected = await reconcileCalendar(tx, who.actorId, who.at);
    await enqueuePush(tx, source, affected, "schedule_changed");
  }
}
