import { randomUUID } from "node:crypto";
import { type Message, type Prisma, type Tx, withSchool } from "@ds/db";
import { receiptStore } from "@ds/integrations/storage";
import {
  openWhatsapp,
  type ProviderAccount,
  type SendInput,
  type WhatsappDriver,
  WhatsappError,
} from "@ds/integrations/whatsapp";
import { studentMessageTypes } from "@ds/shared";
import type { WaSendJob } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { now } from "@ds/shared/time";
import { credentials } from "./account.js";
import { alertOwner, lockSchool, staleBefore } from "./records.js";
import {
  ReceiptPending,
  ReceiptUnavailable,
  receiptLink,
  studentMessage,
} from "./student-message.js";

/** The job ran before its message may be sent. Put it back until then. */
export class Deferred extends Error {
  constructor(readonly until: Date) {
    super("WhatsApp message is not due");
  }
}

const sendable: string[] = [...studentMessageTypes, "m7_owner_test"];
const released = { claimId: null, claimedAt: null };

/** Rows that no worker holds and that were never handed to Meta. */
export const unsent = (at: Date) =>
  ({
    relatedType: { in: sendable },
    status: "queued",
    dispatchStartedAt: null,
    OR: [{ claimedAt: null }, { claimedAt: { lt: staleBefore(at) } }],
  }) satisfies Prisma.MessageWhereInput;

type Claimed = Message & { claimId: string };
async function claim({ schoolId, messageId: id }: WaSendJob, at: Date) {
  return withSchool(schoolId, async (tx) => {
    const [row] = await tx.message.updateManyAndReturn({
      where: { id, ...unsent(at), sendAfter: { lte: at } },
      data: { claimId: randomUUID(), claimedAt: at },
    });
    if (row) return row as Claimed;
    const early = await tx.message.findFirst({
      where: { id, ...unsent(at), sendAfter: { gt: at } },
      select: { sendAfter: true },
    });
    if (early?.sendAfter) throw new Deferred(early.sendAfter);
  });
}

type Skipped = { skip: string };
type Ready = { access: ProviderAccount; input: SendInput; params?: Record<string, string> };

/** The owner test reply goes to the person who sent the phrase, while the test still counts. */
async function ownerReply(tx: Tx, message: Claimed): Promise<{ input: SendInput } | Skipped> {
  const { schoolId, id, relatedId, generationId } = message;
  const attempt = await tx.whatsappAttempt.findFirst({
    where: { id: relatedId ?? "", kind: "test", stage: "matched", generationId },
  });
  if (!attempt?.inputEnc) return { skip: "test_ended" };
  const to = openWhatsapp(attempt.inputEnc, schoolId, "recipient", attempt.id);
  return { input: { kind: "owner_confirmation", to, correlationId: id } };
}

async function check(
  tx: Tx,
  message: Claimed,
  driver: WhatsappDriver,
  documentUrl: string | undefined,
  at: Date,
): Promise<Ready | Skipped> {
  const school = await tx.school.findFirstOrThrow({
    select: { planStatus: true, planExpiresAt: true },
  });
  if (isSchoolReadOnly(school.planStatus, school.planExpiresAt, at))
    return { skip: "school_read_only" };
  const account = await tx.whatsappAccount.findFirst({
    where: { driver: driver.name, status: { not: "disconnected" } },
  });
  if (!account) return { skip: "whatsapp_not_connected" };
  if (account.generationId !== message.generationId) return { skip: "sender_changed" };
  const outcome =
    message.relatedType === "m7_owner_test"
      ? await ownerReply(tx, message)
      : await studentMessage(tx, message, account.status === "connected", documentUrl);
  return "skip" in outcome ? outcome : { access: credentials(account), ...outcome };
}

/**
 * Check everything again under the school lock and save the dispatch marker in the same
 * transaction. After it commits, this message is sent at most once.
 */
async function begin(
  message: Claimed,
  driver: WhatsappDriver,
  documentUrl: string | undefined,
): Promise<Ready | undefined> {
  const { id, schoolId, claimId } = message;
  return withSchool(schoolId, async (tx) => {
    await lockSchool(tx);
    const at = now();
    const held = await tx.message.findFirst({ where: { id, claimId, dispatchStartedAt: null } });
    // Undo, a void, STOP or another worker changed the row meanwhile.
    if (!held) return;
    const outcome = await check(tx, message, driver, documentUrl, at);
    if ("skip" in outcome) {
      await tx.message.update({
        where: { id },
        data: { ...released, status: "skipped", skipReason: outcome.skip },
      });
      await endOwnerTest(tx, message, "failed");
      return;
    }
    await tx.message.update({
      where: { id },
      data: { dispatchStartedAt: at, params: outcome.params },
    });
    return outcome;
  });
}

/** Forget who asked for the test. Its result now depends only on delivery reports. */
async function endOwnerTest(tx: Tx, message: Message, outcome: "sent" | "failed") {
  if (message.relatedType !== "m7_owner_test" || !message.relatedId) return;
  await tx.whatsappAttempt.updateMany({
    where: { id: message.relatedId, kind: "test", stage: "matched" },
    data:
      outcome === "sent"
        ? { stage: "sent", inputEnc: null }
        : { stage: "failed", errorCode: "reply_failed", inputEnc: null },
  });
}

/** Tell the owner about a student's message. The test screen already shows its own result. */
export async function reportFailure(tx: Tx, message: Message, error: string, at: Date) {
  if (message.relatedType === "m7_owner_test") return;
  await alertOwner(tx, {
    schoolId: message.schoolId,
    entity: "message",
    entityId: message.id,
    action: "message_failed",
    after: { error },
    at,
  });
}

type Result = { waMessageId: string } | { rejected: string; final: boolean } | { uncertain: true };

/** Record the outcome if this worker still holds the message. A delivery report may win. */
async function finish(message: Claimed, result: Result) {
  const { id, schoolId, claimId } = message;
  await withSchool(schoolId, async (tx) => {
    await lockSchool(tx);
    const at = now();
    const settle = (data: Prisma.MessageUncheckedUpdateManyInput) =>
      tx.message.updateMany({ where: { id, claimId }, data: { ...released, ...data } });
    if ("waMessageId" in result) {
      await settle({ status: "sent", waMessageId: result.waMessageId, errorCode: null });
      await endOwnerTest(tx, message, "sent");
    } else if ("uncertain" in result) {
      const { count } = await settle({ uncertainAt: at, errorCode: "delivery_uncertain" });
      await endOwnerTest(tx, message, "sent");
      if (count) await reportFailure(tx, message, "delivery_uncertain", at);
    } else if (result.final) {
      const { count } = await settle({ status: "failed", errorCode: result.rejected });
      if (!count) return;
      await endOwnerTest(tx, message, "failed");
      await reportFailure(tx, message, result.rejected, at);
    } else {
      // Meta definitely refused it, so the next attempt can't duplicate it.
      await settle({ dispatchStartedAt: null, errorCode: result.rejected });
    }
  });
}

/** Do all the work that can be repeated safely. Nothing has been handed to Meta yet. */
async function prepare(message: Claimed, driver: WhatsappDriver, store: typeof receiptStore) {
  const { schoolId, relatedType } = message;
  const documentUrl =
    relatedType === "m7_payment" ? await receiptLink(message, driver, store(schoolId)) : undefined;
  return begin(message, driver, documentUrl);
}

/** Send one message at most once. Throw only when another attempt may help. */
export async function sendMessage(
  job: WaSendJob,
  driver: WhatsappDriver,
  finalAttempt: boolean,
  store = receiptStore,
) {
  const message = await claim(job, now());
  if (!message) return;
  let ready: Ready | undefined;
  try {
    ready = await prepare(message, driver, store);
  } catch (error) {
    const { id, schoolId, claimId } = message;
    const waiting = error instanceof ReceiptPending;
    if (finalAttempt && !waiting) {
      const missing = error instanceof ReceiptUnavailable;
      await failUnsent(schoolId, message, missing ? "receipt_unavailable" : "attempts_exhausted");
    }
    // If the marker was saved after all, keep the claim. The sweeper closes it as uncertain.
    else
      await withSchool(schoolId, (tx) =>
        tx.message.updateMany({ where: { id, claimId, dispatchStartedAt: null }, data: released }),
      );
    if (waiting) return;
    throw new Error("WhatsApp message could not be prepared", { cause: error });
  }
  if (!ready) return;
  let result: Result;
  try {
    result = await driver.send(ready.access, ready.input);
  } catch (error) {
    // Without a definite answer the message may have been accepted.
    if (!(error instanceof WhatsappError) || error.uncertain) result = { uncertain: true };
    else result = { rejected: error.code, final: finalAttempt || !error.retryable };
    await finish(message, result);
    if ("rejected" in result && error instanceof WhatsappError && error.retryable)
      throw new Error("WhatsApp message was not accepted", { cause: error });
    return;
  }
  await finish(message, result);
}

type Held = Pick<Message, "id" | "claimId">;

/** The worker stopped between the marker and the answer. Never repeat it blindly. */
export async function abandonSend(schoolId: string, { id, claimId }: Held) {
  const message = await withSchool(schoolId, (tx) =>
    tx.message.findFirst({ where: { id, claimId, dispatchStartedAt: { not: null } } }),
  );
  if (message?.claimId) await finish(message as Claimed, { uncertain: true });
}

/** Give up on a message that was never handed to Meta. */
export async function failUnsent(
  schoolId: string,
  { id, claimId }: Held,
  errorCode = "attempts_exhausted",
) {
  await withSchool(schoolId, async (tx) => {
    await lockSchool(tx);
    const [message] = await tx.message.updateManyAndReturn({
      where: { id, claimId, status: "queued", dispatchStartedAt: null },
      data: { ...released, status: "failed", errorCode },
    });
    if (!message) return;
    await endOwnerTest(tx, message, "failed");
    await reportFailure(tx, message, errorCode, now());
  });
}
