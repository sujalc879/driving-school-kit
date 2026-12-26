import type { Tx } from "@ds/db";
import type { AuditPage } from "@ds/shared/contract";
import type { z } from "zod";
import { missing, page, paging } from "../../owner/common.js";
import { recorded } from "./redact.js";
import type { auditQuerySchema } from "./schema.js";

/** Who changed what, newest first. Entries never change, so the last row is a safe cursor. */
export async function searchAudit(
  tx: Tx,
  { schoolId, actorId, entity, entityId, ...query }: z.infer<typeof auditQuerySchema>,
): Promise<AuditPage> {
  const where = { schoolId, actorId, entity, entityId };
  if (query.cursor) {
    const last = await tx.auditLog.findFirst({ where: { ...where, id: query.cursor } });
    if (!last) missing();
  }
  const rows = await tx.auditLog.findMany({
    where,
    orderBy: [{ at: "desc" }, { id: "desc" }],
    ...paging(query),
    include: { school: { select: { name: true } } },
  });
  const { items, nextCursor } = page(rows, query.limit);
  const ids = [...new Set(items.flatMap((row) => (row.actorId ? [row.actorId] : [])))];
  const people = await tx.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, role: true },
  });
  return {
    items: items.map((row) => {
      const person = people.find((user) => user.id === row.actorId);
      return {
        id: row.id,
        at: row.at.toISOString(),
        schoolId: row.schoolId,
        schoolName: row.school.name,
        actor: row.actorId
          ? { id: row.actorId, name: person?.name ?? null, role: person?.role ?? null }
          : null,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        before: recorded(row.before),
        after: recorded(row.after),
      };
    }),
    nextCursor,
  };
}
