import { withPlatform } from "@ds/db";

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
export async function eachSchool(visit: (schoolId: string) => Promise<void>) {
  await pages(
    (cursor) => withPlatform((tx) => tx.school.findMany(page(cursor))),
    (school) => visit(school.id),
  );
}
