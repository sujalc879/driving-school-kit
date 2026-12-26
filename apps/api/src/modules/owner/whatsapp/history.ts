import { randomUUID } from "node:crypto";
import type { Message, Prisma, Tx } from "@ds/db";
import { templateVersion, type WhatsappServer, whatsappDigest } from "@ds/integrations/whatsapp";
import { skipReason, studentMessageTypes } from "@ds/shared";
import {
  type Accepted,
  type MessagePage,
  type MessageView,
  type ReceiptStatuses,
  type RequestId,
  templateNameSchema,
} from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { enqueueWhatsapp } from "../../../plugins/after-commit.js";
import { AppError } from "../../../plugins/errors.js";
import { type Actor, audit, missing, type PageQuery, page, paging } from "../common.js";
import { unresolvedFailures } from "./state.js";

const types: string[] = [...studentMessageTypes];
const include = {
  student: true,
  retry: { select: { id: true } },
} satisfies Prisma.MessageInclude;
type Row = Prisma.MessageGetPayload<{ include: typeof include }>;
const outgoing = {
  direction: "out",
  templateName: { in: templateNameSchema.options },
} satisfies Prisma.MessageWhereInput;

/**
 * Which failed messages the owner may send again now. Only the latest attempt counts, its
 * event must still stand, and the student and connection must pass the usual gate.
 */
async function resendable(tx: Tx, rows: Row[], who: Actor, { driver }: WhatsappServer) {
  const failed = rows.filter(
    (m) => m.status === "failed" && !m.retry && types.includes(m.relatedType ?? ""),
  );
  if (!failed.length) return new Set<string>();
  const school = await tx.school.findFirstOrThrow({
    select: { planStatus: true, planExpiresAt: true, whatsappAccount: true },
  });
  const account = school.whatsappAccount;
  const connected = account?.status === "connected" && account.driver === driver;
  const writable = !isSchoolReadOnly(school.planStatus, school.planExpiresAt, who.at);
  if (!connected || !writable) return new Set<string>();

  const related = (type: string) =>
    failed.flatMap((m) => (m.relatedType === type && m.relatedId ? [m.relatedId] : []));
  const enrollment = { select: { status: true, createdAt: true } } as const;
  const payments = await tx.payment.findMany({
    where: {
      id: { in: related("m7_payment") },
      status: "valid",
      receiptFiles: { some: { kind: "original", renderStatus: "ready" } },
    },
    select: { id: true, enrollment },
  });
  const lessons = await tx.enrollmentLesson.findMany({
    where: { activeTickId: { in: related("m7_tick") } },
    select: { activeTickId: true, enrollment },
  });
  const admissions = await tx.enrollment.findMany({
    where: { id: { in: related("m7_admission") } },
    select: { id: true, status: true, createdAt: true },
  });
  const events = new Map([
    ...payments.map((p) => [p.id, p.enrollment] as const),
    ...lessons.map((l) => [l.activeTickId, l.enrollment] as const),
    ...admissions.filter((e) => e.status !== "cancelled").map((e) => [e.id, e] as const),
  ]);
  return new Set(
    failed
      .filter(({ student, relatedId, templateName }) => {
        const event = events.get(relatedId ?? "");
        if (!student || student.archivedAt || !event) return false;
        if (templateName === "course_completed" && event.status !== "completed") return false;
        return skipReason(student, event.createdAt, connected, writable) === null;
      })
      .map((m) => m.id),
  );
}

/** The status people see. Admin uses the same rule. */
export function messageStatus(
  m: Pick<Message, "status" | "uncertainAt" | "relatedType">,
): MessageView["status"] {
  if (m.uncertainAt) return "uncertain";
  // Before M7 a queued row only recorded what would have been sent.
  if (m.status === "queued" && !types.includes(m.relatedType ?? "")) return "historical";
  return m.status;
}

async function views(
  tx: Tx,
  rows: Row[],
  who: Actor,
  whatsapp: WhatsappServer,
  withNames = false,
): Promise<MessageView[]> {
  const allowed = await resendable(tx, rows, who, whatsapp);
  return rows.map((m) => ({
    id: m.id,
    studentId: m.studentId ?? "",
    ...(withNames ? { studentName: m.student?.name } : {}),
    createdAt: m.createdAt.toISOString(),
    template: templateNameSchema.parse(m.templateName),
    status: messageStatus(m),
    reason: m.skipReason ?? m.errorCode,
    paymentId: m.relatedType?.endsWith("_payment") ? m.relatedId : null,
    canResend: allowed.has(m.id),
  }));
}

/** One student's outgoing messages, newest first. Replies stay in the WhatsApp Business app. */
export async function messageHistory(
  tx: Tx,
  studentId: string,
  query: PageQuery,
  who: Actor,
  whatsapp: WhatsappServer,
): Promise<MessagePage> {
  await tx.student.findUniqueOrThrow({ where: { id: studentId }, select: { id: true } });
  const where = { ...outgoing, studentId };
  if (query.cursor && !(await tx.message.findFirst({ where: { ...where, id: query.cursor } })))
    missing();
  const rows = await tx.message.findMany({
    where,
    include,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...paging(query),
  });
  const { items, nextCursor } = page(rows, query.limit);
  return { items: await views(tx, items, who, whatsapp), nextCursor };
}

/** Failures that still need the owner. A resolved row can be the cursor, so page by position. */
export async function messageFailures(
  tx: Tx,
  { cursor, limit }: PageQuery,
  who: Actor,
  whatsapp: WhatsappServer,
): Promise<MessagePage> {
  const last = cursor
    ? ((await tx.message.findFirst({
        where: { ...outgoing, id: cursor },
        select: { id: true, createdAt: true },
      })) ?? missing())
    : null;
  const rows = await tx.message.findMany({
    where: {
      AND: [
        unresolvedFailures(who.at),
        last
          ? {
              OR: [
                { createdAt: { lt: last.createdAt } },
                { createdAt: last.createdAt, id: { lt: last.id } },
              ],
            }
          : {},
      ],
    },
    include,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const { items, nextCursor } = page(rows, limit);
  return { items: await views(tx, items, who, whatsapp, true), nextCursor };
}

/** The latest message for each payment on screen, in the order asked. */
export async function receiptStatuses(
  tx: Tx,
  paymentIds: string[],
  who: Actor,
  whatsapp: WhatsappServer,
): Promise<ReceiptStatuses> {
  if ((await tx.payment.count({ where: { id: { in: paymentIds } } })) !== paymentIds.length)
    missing();
  const rows = await tx.message.findMany({
    where: {
      ...outgoing,
      relatedType: { in: ["m5_payment", "m7_payment"] },
      relatedId: { in: paymentIds },
      retry: { is: null },
    },
    include,
  });
  const messages = await views(tx, rows, who, whatsapp);
  return {
    items: paymentIds.map((paymentId) => ({
      paymentId,
      message: messages.find((m) => m.paymentId === paymentId) ?? null,
    })),
  };
}

export async function replayResend(tx: Tx, id: string, { clientRequestId }: RequestId) {
  const prior = await tx.message.findFirst({
    where: { clientRequestId },
    select: { id: true, retryOfId: true },
  });
  if (!prior) return null;
  if (prior.retryOfId !== id.toLowerCase())
    throw new AppError(
      409,
      "REQUEST_CONFLICT",
      "This request was already used for another message.",
    );
  return { id: prior.id };
}

/** Send a failed message again as a new attempt. The failed one keeps its own record. */
export async function resendMessage(
  tx: Tx,
  id: string,
  input: RequestId,
  who: Actor,
  whatsapp: WhatsappServer,
): Promise<{ created: boolean; result: Accepted }> {
  const prior = await replayResend(tx, id, input);
  if (prior) return { created: false, result: prior };
  const { schoolId, at } = who;
  const failed =
    (await tx.message.findFirst({
      where: { ...outgoing, id, relatedType: { in: types } },
      include,
    })) ?? missing();
  const { student, templateName, attemptNo, params } = failed;
  if (!student || !attemptNo || !(await resendable(tx, [failed], who, whatsapp)).has(failed.id))
    throw new AppError(409, "MESSAGE_NOT_RESENDABLE", "This message can't be sent again now.");
  const { generationId } = await tx.whatsappAccount.findFirstOrThrow();
  const next = attemptNo + 1;
  const messageId = randomUUID();
  await tx.message.create({
    data: {
      id: messageId,
      schoolId,
      // The owner may have corrected the phone. A new attempt uses today's details.
      studentId: student.id,
      recipientDigest: whatsappDigest(student.phoneE164, schoolId, "recipient"),
      generationId,
      direction: "out",
      kind: "template",
      status: "queued",
      templateName,
      templateVersion: templateVersion(templateNameSchema.parse(templateName)),
      params: params ?? {},
      relatedType: failed.relatedType,
      relatedId: failed.relatedId,
      idempotencyKey: `${failed.idempotencyKey?.replace(/:\d+$/, "")}:${next}`,
      attemptNo: next,
      retryOfId: failed.id,
      clientRequestId: input.clientRequestId,
      createdAt: at,
      sendAfter: at,
    },
  });
  await audit(tx, who, "message", messageId, "resend", undefined, {
    retryOf: failed.id,
    attempt: next,
  });
  enqueueWhatsapp(tx, { schoolId, messageId });
  return { created: true, result: { id: messageId } };
}
