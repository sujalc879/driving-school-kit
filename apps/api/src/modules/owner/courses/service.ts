import type { Course, Tx } from "@ds/db";
import type { Course as CourseView } from "@ds/shared/contract";
import { type Actor, audit, type PageQuery, page, paging } from "../common.js";

const include = { lessons: { orderBy: { seq: "asc" as const }, select: { title: true } } };
function view({
  id,
  name,
  feePaise,
  classMinutes,
  isActive,
  lessons,
}: Course & { lessons: { title: string }[] }) {
  return { id, name, feePaise, classMinutes, isActive, lessons: lessons.map((l) => l.title) };
}
export async function list(tx: Tx, q: PageQuery) {
  const rows = await tx.course.findMany({
    ...paging(q),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    include,
  });
  return page(rows.map(view), q.limit);
}
export async function get(tx: Tx, id: string) {
  return view(await tx.course.findUniqueOrThrow({ where: { id }, include }));
}
type Input = Omit<CourseView, "id">;
async function titles(tx: Tx, schoolId: string, courseId: string, lessons: string[]) {
  await tx.courseLesson.createMany({
    data: lessons.map((title, i) => ({ schoolId, courseId, seq: i + 1, title })),
  });
}
export async function create(tx: Tx, { lessons, ...data }: Input, who: Actor) {
  const { id } = await tx.course.create({ data: { ...data, schoolId: who.schoolId } });
  await titles(tx, who.schoolId, id, lessons);
  await audit(tx, who, "course", id, "create", undefined, { lessons: lessons.length });
  return get(tx, id);
}
export async function update(tx: Tx, id: string, { lessons, ...data }: Partial<Input>, who: Actor) {
  await tx.course.update({ where: { id }, data });
  if (lessons) {
    await tx.courseLesson.deleteMany({ where: { courseId: id } });
    await titles(tx, who.schoolId, id, lessons);
  }
  await audit(tx, who, "course", id, "update", undefined, {
    fields: [...Object.keys(data), ...(lessons ? ["lessons"] : [])],
  });
  return get(tx, id);
}
