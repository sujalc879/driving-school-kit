import type { Tx } from "./client.js";

type Filters = {
  limit: number;
  cursor?: string;
  q?: string;
  trainerId?: string;
  courseId?: string;
  status?: string;
  archived: boolean;
  balanceDue?: boolean;
};
type Row = { id: string; name: string; phone: string; archivedAt: Date | null; balance: bigint };
// Filter and aggregate before pagination. A student can have several enrollments and payments.
export async function studentList(tx: Tx, q: Filters) {
  const digits = q.q?.replace(/[^0-9]/g, "") || null;
  const rows = await tx.$queryRaw<Row[]>`
 SELECT s.id,s.name,s.phone_e164 AS phone,s.archived_at AS "archivedAt",b.balance
 FROM students s
 CROSS JOIN LATERAL (
 SELECT coalesce(sum(e.fee_paise-e.discount_paise-
 (SELECT coalesce(sum(p.amount_paise),0) FROM payments p WHERE p.enrollment_id=e.id AND p.status='valid')),0)::bigint AS balance
 FROM enrollments e WHERE e.student_id=s.id
 ) b
 WHERE (s.archived_at IS NOT NULL)=${q.archived}
 AND (${q.cursor ?? null}::uuid IS NULL OR s.id>${q.cursor ?? null}::uuid)
 AND (${q.q ?? null}::text IS NULL OR strpos(lower(s.name),lower(${q.q ?? null}::text))>0 OR strpos(s.phone_e164,${digits}::text)>0)
 AND (${q.balanceDue ?? null}::boolean IS NULL OR (b.balance>0)=${q.balanceDue ?? null}::boolean)
 AND (${!(q.trainerId || q.courseId || q.status)} OR EXISTS (
 SELECT 1 FROM enrollments f WHERE f.student_id=s.id
 AND (${q.trainerId ?? null}::uuid IS NULL OR f.trainer_id=${q.trainerId ?? null}::uuid)
 AND (${q.courseId ?? null}::uuid IS NULL OR f.course_id=${q.courseId ?? null}::uuid)
 AND (${q.status ?? null}::text IS NULL OR f.status::text=${q.status ?? null}::text)))
 ORDER BY s.id LIMIT ${q.limit + 1}`;
  return rows.map(({ balance, archivedAt, ...row }) => ({
    ...row,
    archivedAt: archivedAt?.toISOString() ?? null,
    balancePaise: Number(balance),
  }));
}
