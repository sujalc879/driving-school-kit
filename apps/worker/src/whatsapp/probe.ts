import type { Message, Tx } from "@ds/db";
import {
  type CallbackEvent,
  ownerConfirmation,
  sealWhatsapp,
  whatsappDigest,
} from "@ds/integrations/whatsapp";
import { challengeText } from "@ds/shared";
import type { WaJob } from "@ds/shared/contract";
import type { matchStudent, Source } from "./identity.js";
import { recordChange } from "./records.js";

type Inbound = Extract<CallbackEvent, { kind: "message" | "opt_out" }>;
type Match = Awaited<ReturnType<typeof matchStudent>>;

/**
 * Recognize the phrase that an owner was asked to send. A match is never stored as a
 * message. It allows one fixed reply to the person who sent it, and nothing else.
 */
export async function receiveChallenge(
  tx: Tx,
  { schoolId, generationId, account }: Source,
  event: Inbound,
  { student, conflicts }: Match,
  at: Date,
): Promise<WaJob[] | undefined> {
  const text = challengeText(event.text ?? "");
  if (!text) return;
  const stateHash = whatsappDigest(text, schoolId, "challenge");
  const attempt = await tx.whatsappAttempt.findFirst({ where: { kind: "test", stateHash } });
  if (!attempt) return;
  const { id } = attempt;
  const sentAt = new Date(event.at);
  // Meta's time has whole seconds. Used, replaced, late or previous-number phrases do nothing.
  if (
    attempt.stage !== "pending" ||
    attempt.generationId !== generationId ||
    sentAt >= attempt.expiresAt ||
    +sentAt < +attempt.createdAt - 60_000
  )
    return [];
  const refusal = !event.phone
    ? "number_hidden"
    : event.phone === account.displayPhone
      ? "same_number"
      : conflicts.length
        ? "sender_unclear"
        : student?.optedOutAt
          ? "sender_opted_out"
          : null;
  if (refusal || !event.phone) {
    await tx.whatsappAttempt.update({
      where: { id },
      data: { stage: "failed", errorCode: refusal, inputEnc: null },
    });
    return [];
  }
  await tx.whatsappAttempt.update({
    where: { id },
    data: { stage: "matched", inputEnc: sealWhatsapp(event.phone, schoolId, "recipient", id) },
  });
  const message = await tx.message.create({
    data: {
      schoolId,
      generationId,
      direction: "out",
      kind: "text",
      status: "queued",
      body: ownerConfirmation,
      relatedType: "m7_owner_test",
      relatedId: id,
      idempotencyKey: `owner_test:${id}`,
      sendAfter: at,
      createdAt: at,
    },
    select: { id: true },
  });
  return [{ schoolId, messageId: message.id }];
}

/** Delivery of the reply is the proof. Failure lets the owner try again. */
export async function settleOwnerTest(
  tx: Tx,
  { schoolId, relatedId, generationId, status }: Message,
  at: Date,
): Promise<WaJob[]> {
  const passed = status === "delivered" || status === "read";
  if (!relatedId || !(passed || status === "failed")) return [];
  const settled = await tx.whatsappAttempt.updateMany({
    where: { id: relatedId, kind: "test", stage: { in: ["matched", "sent"] } },
    data: passed
      ? { stage: "completed", completedAt: at, inputEnc: null }
      : { stage: "failed", errorCode: "reply_failed", inputEnc: null },
  });
  if (!settled.count || !passed) return [];
  // An earlier number's test proves nothing about the current one.
  const [account] = await tx.whatsappAccount.updateManyAndReturn({
    where: { generationId, testPassedAt: null },
    data: { testPassedAt: at, healthDueAt: at },
    select: { id: true },
  });
  if (!account) return [];
  await recordChange(tx, {
    schoolId,
    entity: "whatsapp_account",
    entityId: account.id,
    action: "update",
    after: { testPassed: true },
    at,
  });
  return [{ schoolId, accountId: account.id }];
}
