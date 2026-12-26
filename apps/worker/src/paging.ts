import { type Prisma, withPlatform } from "@ds/db";

export const pageSize = 100;

export async function pages<Row extends { id: string }>(
  read: (cursor?: string) => Promise<Row[]>,
  visit: (row: Row) => Promise<void>,
) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await read(cursor);
    for (const row of rows) await visit(row);
    if (rows.length < pageSize) return;
    cursor = rows.at(-1)?.id;
  }
}
export const page = (gt?: string) => ({
  where: { id: { gt } },
  take: pageSize,
  orderBy: { id: "asc" as const },
  select: { id: true },
});
/** Visit every school, or only the ones that have something to do. */
export async function eachSchool(
  visit: (schoolId: string) => Promise<void>,
  due: Prisma.SchoolWhereInput = {},
) {
  await pages(
    (cursor) =>
      withPlatform((tx) => {
        const { where, ...rest } = page(cursor);
        return tx.school.findMany({ ...rest, where: { ...due, ...where } });
      }),
    (school) => visit(school.id),
  );
}
