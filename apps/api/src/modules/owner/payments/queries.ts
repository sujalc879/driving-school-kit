import type { Tx } from "@ds/db";
import { dateOnly, istDate } from "@ds/shared";
import { collectionsSchema, type PaymentPage } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { missing, type PageQuery, page, paging } from "../common.js";

export async function paid(tx: Tx, enrollmentId: string) {
  const result = await tx.payment.aggregate({
    where: { enrollmentId, status: "valid" },
    _sum: { amountPaise: true },
  });
  return result._sum.amountPaise ?? 0;
}
export async function paymentHistory(
  tx: Tx,
  enrollmentId: string,
  query: PageQuery,
  at: Date,
): Promise<PaymentPage> {
  // Keep the balance and rows in sync across a concurrent payment or void.
  await tx.$queryRaw`SELECT id FROM enrollments WHERE id=${enrollmentId}::uuid FOR SHARE`;
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    include: { school: true, student: true, course: true },
  });
  if (query.cursor && !(await tx.payment.findFirst({ where: { id: query.cursor, enrollmentId } })))
    missing();
  const rows = await tx.payment.findMany({
    where: { enrollmentId },
    orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    ...paging(query),
    include: { receiptFiles: { orderBy: { kind: "asc" } } },
  });
  const { items, nextCursor } = page(rows, query.limit);
  const messages = await tx.message.findMany({
    where: {
      relatedType: { in: ["m5_payment", "m7_payment"] },
      relatedId: { in: items.map((p) => p.id) },
    },
    // The latest attempt comes first.
    orderBy: [{ createdAt: "desc" }, { attemptNo: { sort: "desc", nulls: "last" } }],
    select: { relatedId: true, relatedType: true, status: true },
  });
  const paidPaise = await paid(tx, enrollmentId);
  return {
    studentId: e.studentId,
    studentName: e.student.name,
    courseName: e.course.name,
    archived: !!e.student.archivedAt,
    status: e.status,
    nextCursor,
    feePaise: e.feePaise,
    discountPaise: e.discountPaise,
    paidPaise,
    balancePaise: e.feePaise - e.discountPaise - paidPaise,
    today: istDate(at),
    readOnly: isSchoolReadOnly(e.school.planStatus, e.school.planExpiresAt, at),
    items: items.map((p) => {
      const message = messages.find((m) => m.relatedId === p.id);
      // Installed apps read "queued" as "delivery disabled", which is true only before M7.
      // Newer apps read delivery from the receipt status endpoint instead.
      const messageStatus =
        message?.status === "skipped" ||
        (message?.status === "queued" && message.relatedType === "m5_payment")
          ? message.status
          : null;
      return {
        id: p.id,
        amountPaise: p.amountPaise,
        mode: p.mode,
        paidOn: dateOnly(p.paidOn),
        ...(p.upiRef ? { upiRef: p.upiRef } : {}),
        ...(p.note ? { note: p.note } : {}),
        receiptNo: p.receiptNo,
        status: p.status,
        voidReason: p.voidReason,
        voidedAt: p.voidedAt?.toISOString() ?? null,
        messageStatus,
        files: p.receiptFiles.map((f) => ({
          id: f.id,
          kind: f.kind,
          renderStatus: f.renderStatus,
          // An existing PDF can still be downloaded without the inputs for a new VOID copy.
          missingInputs: f.renderInput === null,
        })),
      };
    }),
  };
}

export async function collections(tx: Tx, at: Date) {
  const today = istDate(at),
    monthStart = `${today.slice(0, 7)}-01`;
  const [row] = await tx.$queryRaw<{ day: bigint; month: bigint; due: bigint }[]>`
 WITH paid AS (
   SELECT enrollment_id,sum(amount_paise) AS amount FROM payments WHERE status='valid' GROUP BY enrollment_id
 ), balances AS (
   SELECT coalesce(sum(e.fee_paise-e.discount_paise-coalesce(p.amount,0)),0)::bigint AS due
   FROM enrollments e JOIN students s ON s.id=e.student_id
   LEFT JOIN paid p ON p.enrollment_id=e.id
   WHERE e.status IN ('active','completed') AND s.archived_at IS NULL
 )
 SELECT coalesce(sum(amount_paise) FILTER(WHERE paid_on=${today}::date),0) AS day,
 coalesce(sum(amount_paise),0) AS month,(SELECT due FROM balances) AS due
 FROM payments WHERE status='valid' AND paid_on BETWEEN ${monthStart}::date AND ${today}::date`;
  if (!row) throw Error("Missing collection totals");
  return collectionsSchema.parse({
    today,
    todayPaise: Number(row.day),
    monthPaise: Number(row.month),
    outstandingPaise: Number(row.due),
  });
}
