import { feeRange } from "@ds/shared";
import {
  type FeeReport,
  type FeeReportQuery,
  type Period,
  type ReportDocument,
  type ReportRow,
  reportDocumentSchema,
  type Summary,
  type Totals,
} from "@ds/shared/contract";
import type { Tx } from "./client.js";

type Aggregate = {
  bucket: string | null;
  courseId: string | null;
  courseName: string | null;
  cash: bigint;
  upi: bigint;
  receipts: bigint;
  voids: bigint;
};

function integer(value: bigint) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw Error("Fee report exceeds integer precision");
  return result;
}

async function summary(tx: Tx, { view, period }: Period): Promise<Summary> {
  const { start, endExclusive, buckets } = feeRange({ view, period });
  // One ledger scan for the period, the calendar breakdown and the course split.
  // A payment counts once even if no receipt PDF exists or a VOID copy was issued.
  const rows = await tx.$queryRaw<Aggregate[]>`
    WITH ledger AS (
      SELECT CASE WHEN ${view} = 'monthly' THEN p.paid_on
                  ELSE date_trunc('month', p.paid_on::timestamp)::date END AS bucket,
             c.id AS course_id, c.name AS course_name, p.status, p.mode, p.amount_paise
      FROM payments p
      JOIN enrollments e ON (e.school_id,e.id) = (p.school_id,p.enrollment_id)
      JOIN courses c ON (c.school_id,c.id) = (e.school_id,e.course_id)
      WHERE p.paid_on >= ${start}::date AND p.paid_on < ${endExclusive}::date
    )
    SELECT to_char(bucket::timestamp,'YYYY-MM-DD') AS bucket,
           course_id AS "courseId", course_name AS "courseName",
           coalesce(sum(amount_paise) FILTER (WHERE status='valid' AND mode='cash'),0)::bigint AS cash,
           coalesce(sum(amount_paise) FILTER (WHERE status='valid' AND mode='upi'),0)::bigint AS upi,
           count(*) FILTER (WHERE status='valid') AS receipts,
           count(*) FILTER (WHERE status='void') AS voids
    FROM ledger
    GROUP BY GROUPING SETS ((), (bucket), (course_id,course_name))
    ORDER BY course_name, course_id`;
  const dates = new Map<string, Totals>();
  const courses: Summary["courses"] = [];
  let overall: (Totals & { voidCount: number }) | undefined;
  for (const row of rows) {
    const totals = {
      collectedPaise: integer(row.cash + row.upi),
      cashPaise: integer(row.cash),
      upiPaise: integer(row.upi),
      receiptCount: integer(row.receipts),
    };
    if (row.bucket !== null) dates.set(row.bucket, totals);
    else if (row.courseId !== null && row.courseName !== null) {
      if (totals.receiptCount)
        courses.push({ ...totals, courseId: row.courseId, courseName: row.courseName });
    } else overall = { ...totals, voidCount: integer(row.voids) };
  }
  if (!overall) throw Error("Missing fee report totals");
  const zero = { collectedPaise: 0, cashPaise: 0, upiPaise: 0, receiptCount: 0 };
  const breakdown = buckets.map((bucket) => ({ bucket, ...(dates.get(bucket) ?? zero) }));
  return { view, period, start, endExclusive, ...overall, breakdown, courses };
}

type Selection = Pick<Summary, "start" | "endExclusive">;
type Page = Pick<FeeReportQuery, "status" | "cursor" | "limit">;
type PaymentRow = Omit<ReportRow, "voidedAt"> & { voidedAt: Date | null };

async function page(tx: Tx, { start, endExclusive }: Selection, { status, cursor, limit }: Page) {
  // Compare the full PostgreSQL timestamp, including microseconds, before the UUID tie-break.
  const rows = await tx.$queryRaw<PaymentRow[]>`
    SELECT p.id, p.receipt_no AS "receiptNo", to_char(p.paid_on::timestamp,'YYYY-MM-DD') AS "paidOn",
           s.name AS "studentName", c.name AS "courseName", p.amount_paise AS "amountPaise",
           p.mode::text AS mode, p.status::text AS status, p.voided_at AS "voidedAt"
    FROM payments p
    JOIN enrollments e ON (e.school_id,e.id) = (p.school_id,p.enrollment_id)
    JOIN students s ON (s.school_id,s.id) = (e.school_id,e.student_id)
    JOIN courses c ON (c.school_id,c.id) = (e.school_id,e.course_id)
    WHERE p.paid_on >= ${start}::date AND p.paid_on < ${endExclusive}::date
      AND p.status = ${status}::payment_status
      AND (${cursor ?? null}::uuid IS NULL OR
           (p.paid_on,p.created_at,p.id) < (SELECT paid_on,created_at,id FROM payments WHERE id=${cursor ?? null}::uuid))
    ORDER BY p.paid_on DESC,p.created_at DESC,p.id DESC LIMIT ${limit + 1}`;
  const items = rows
    .slice(0, limit)
    .map((r) => ({ ...r, voidedAt: r.voidedAt?.toISOString() ?? null }));
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}

export async function feeReport(tx: Tx, query: FeeReportQuery): Promise<FeeReport> {
  const totals = await summary(tx, query);
  if (query.cursor) {
    await tx.payment.findFirstOrThrow({
      where: {
        id: query.cursor,
        status: query.status,
        paidOn: { gte: `${totals.start}T00:00:00Z`, lt: `${totals.endExclusive}T00:00:00Z` },
      },
      select: { id: true },
    });
  }
  return { ...totals, ...(await page(tx, totals, query)) };
}

async function all(tx: Tx, totals: Summary, status: Page["status"]) {
  const rows: ReportRow[] = [];
  let cursor: string | undefined;
  do {
    const { items, nextCursor } = await page(tx, totals, { status, cursor, limit: 1000 });
    rows.push(...items);
    cursor = nextCursor ?? undefined;
  } while (cursor);
  return rows;
}

export async function reportDocument(tx: Tx, period: Period, at: Date): Promise<ReportDocument> {
  const totals = await summary(tx, period);
  // Both renderers work in memory. Refuse oversized files before fetching any details.
  if (totals.receiptCount + totals.voidCount > 25_000)
    throw Error("Choose a shorter period for this export");
  const school = await tx.school.findFirstOrThrow({ select: { name: true } });
  const valid = await all(tx, totals, "valid");
  const voided = await all(tx, totals, "void");
  const sum = (mode: ReportRow["mode"]) =>
    valid.reduce((n, r) => n + (r.mode === mode ? r.amountPaise : 0), 0);
  if (
    valid.length !== totals.receiptCount ||
    voided.length !== totals.voidCount ||
    sum("cash") !== totals.cashPaise ||
    sum("upi") !== totals.upiPaise
  ) {
    throw Error("Fee export does not reconcile");
  }
  return reportDocumentSchema.parse({
    ...totals,
    schoolName: school.name,
    asOf: at.toISOString(),
    valid,
    voided,
  });
}
