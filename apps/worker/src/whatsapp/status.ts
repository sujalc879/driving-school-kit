import { type MessageStatus, skipDeliveries, type Tx } from "@ds/db";
import type { CallbackEvent } from "@ds/integrations/whatsapp";
import { learnIdentity, matchStudent, type Source } from "./identity.js";
import { alertOwner } from "./records.js";

type StatusEvent = Extract<CallbackEvent, { kind: "status" }>;

/** The report can arrive before the message has Meta's ID. A retry finds it. */
export class UnmatchedStatus extends Error {}

const progress: Record<MessageStatus, number> = {
  queued: 0,
  skipped: 0,
  sent: 1,
  failed: 1,
  delivered: 2,
  read: 3,
};
// Meta doesn't promise an order. Proof of delivery replaces a failure, never the reverse.
function isNews(current: MessageStatus, reported: StatusEvent["status"]) {
  if (reported === "failed") return !["failed", "delivered", "read"].includes(current);
  return progress[reported] > progress[current];
}

export async function applyStatus(tx: Tx, source: Source, event: StatusEvent, at: Date) {
  const { schoolId, generationId } = source;
  const message = await tx.message.findFirst({
    where: {
      direction: "out",
      generationId,
      ...(event.correlationId ? { id: event.correlationId } : { waMessageId: event.id }),
    },
  });
  if (!message) throw new UnmatchedStatus();
  // Our ID and Meta's must name the same transmission.
  if (message.waMessageId && message.waMessageId !== event.id) return "provider_id_mismatch";
  const { id, studentId } = message;

  if (isNews(message.status, event.status)) {
    await tx.message.update({
      where: { id },
      data: {
        status: event.status,
        waMessageId: event.id,
        errorCode: event.error,
        skipReason: null,
        claimId: null,
        claimedAt: null,
        uncertainAt: null,
        dispatchStartedAt: message.dispatchStartedAt ?? at,
      },
    });
    if (event.status === "failed")
      await alertOwner(tx, {
        schoolId,
        entity: "message",
        entityId: id,
        action: "message_failed",
        after: { error: event.error },
        at,
      });
    else if (event.status !== "sent") await skipLaterAttempts(tx, id);
  }
  if (studentId) {
    const { student } = await matchStudent(tx, event);
    if (student?.id === studentId) await learnIdentity(tx, source, student, event, at);
  }
}

/** The student has this message, so an unsent resend of it is no longer needed. */
async function skipLaterAttempts(tx: Tx, id: string) {
  let current: string | undefined = id;
  while (current) {
    const next: { id: string } | null = await tx.message.findFirst({
      where: { retryOfId: current },
      select: { id: true },
    });
    if (next) await skipDeliveries(tx, { id: next.id }, "already_delivered");
    current = next?.id;
  }
}
