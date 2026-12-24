import { type MessageStatus, skipDeliveries, type Tx } from "@ds/db";
import type { CallbackEvent } from "@ds/integrations/whatsapp";
import type { WaJob } from "@ds/shared/contract";
import { learnIdentity, matchStudent, type Outcome, type Source } from "./identity.js";
import { settleOwnerTest } from "./probe.js";
import { reportFailure } from "./send.js";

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

export async function applyStatus(
  tx: Tx,
  source: Source,
  event: StatusEvent,
  at: Date,
): Promise<Outcome> {
  const { generationId } = source;
  const message = await tx.message.findFirst({
    where: {
      direction: "out",
      generationId,
      ...(event.correlationId ? { id: event.correlationId } : { waMessageId: event.id }),
    },
  });
  if (!message) throw new UnmatchedStatus();
  // Our ID and Meta's must name the same transmission.
  if (message.waMessageId && message.waMessageId !== event.id)
    return { failure: "provider_id_mismatch" };
  const { id, studentId } = message;
  let jobs: WaJob[] = [];

  if (isNews(message.status, event.status)) {
    const updated = await tx.message.update({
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
    if (updated.relatedType === "m7_owner_test") jobs = await settleOwnerTest(tx, updated, at);
    else if (event.status === "failed")
      await reportFailure(tx, updated, event.error ?? "meta_unknown", at);
    else if (event.status !== "sent") await skipLaterAttempts(tx, id);
  }
  if (studentId) {
    const { student } = await matchStudent(tx, event);
    if (student?.id === studentId) await learnIdentity(tx, source, student, event, at);
  }
  return { jobs };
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
