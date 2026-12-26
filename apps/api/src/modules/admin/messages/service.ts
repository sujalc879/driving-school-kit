import type { Prisma, Tx } from "@ds/db";
import { studentMessageTypes } from "@ds/shared";
import { type AdminMessages, type MessageFilter, templateNameSchema } from "@ds/shared/contract";
import type { z } from "zod";
import { missing, page } from "../../owner/common.js";
import { messageStatus } from "../../owner/whatsapp/history.js";
import type { adminMessagesQuerySchema } from "./schema.js";

const shown: Record<MessageFilter, Prisma.MessageWhereInput> = {
  attention: { OR: [{ status: "failed" }, { uncertainAt: { not: null } }] },
  skipped: { status: "skipped" },
  waiting: {
    status: "queued",
    uncertainAt: null,
    relatedType: { in: [...studentMessageTypes] },
  },
  sent: { status: { in: ["sent", "delivered", "read"] } },
};
// Never select the student, the recipient, the text or its values.
const select = {
  id: true,
  schoolId: true,
  createdAt: true,
  templateName: true,
  status: true,
  relatedType: true,
  uncertainAt: true,
  skipReason: true,
  errorCode: true,
  attemptNo: true,
  school: { select: { name: true } },
} satisfies Prisma.MessageSelect;

/** Messages to students in every school, newest first. Replies are never listed. */
export async function listMessages(
  tx: Tx,
  { schoolId, show, cursor, limit }: z.infer<typeof adminMessagesQuerySchema>,
): Promise<AdminMessages> {
  // The status of the last row can change before the next page, so continue from its place.
  const last = cursor
    ? ((await tx.message.findUnique({
        where: { id: cursor },
        select: { id: true, createdAt: true },
      })) ?? missing())
    : null;
  const rows = await tx.message.findMany({
    where: {
      AND: [
        { direction: "out", templateName: { in: templateNameSchema.options }, schoolId },
        show ? shown[show] : {},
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
    select,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const { items, nextCursor } = page(rows, limit);
  return {
    items: items.map((m) => ({
      id: m.id,
      schoolId: m.schoolId,
      schoolName: m.school.name,
      createdAt: m.createdAt.toISOString(),
      template: templateNameSchema.parse(m.templateName),
      status: messageStatus(m),
      reason: m.skipReason ?? m.errorCode,
      attempt: m.attemptNo,
    })),
    nextCursor,
  };
}
