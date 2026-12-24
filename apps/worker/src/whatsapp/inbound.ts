import { retryIdentityConflicts, type Tx, withSchool } from "@ds/db";
import { type CallbackEvent, callbackEventSchema, openWhatsapp } from "@ds/integrations/whatsapp";
import type { WaInboundJob, WaJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import {
  changeIdentity,
  learnIdentity,
  matchStudent,
  type Outcome,
  optOut,
  type Source,
} from "./identity.js";
import { receiveChallenge } from "./probe.js";
import { lockSchool } from "./records.js";
import { applyStatus, UnmatchedStatus } from "./status.js";

type Inbound = Extract<CallbackEvent, { kind: "message" | "opt_out" }>;

async function receive(tx: Tx, source: Source, event: Inbound, at: Date): Promise<Outcome> {
  const { schoolId, generationId } = source;
  const match = await matchStudent(tx, event);
  const { student, conflicts } = match;
  const jobs = await receiveChallenge(tx, source, event, match, at);
  if (jobs) return { jobs };
  if (conflicts.length) return { failure: "identity_conflict" };
  const sentAt = new Date(event.at);
  // Unmatched text stays unassigned. The owner reads replies in the WhatsApp Business app.
  if (event.text !== null)
    await tx.message.createMany({
      data: {
        schoolId,
        generationId,
        studentId: student?.id,
        direction: "in",
        kind: "text",
        status: "delivered",
        body: event.text,
        waMessageId: event.id,
        waUserId: event.userId,
        createdAt: sentAt,
      },
      skipDuplicates: true,
    });
  if (!student) return {};
  await learnIdentity(tx, source, student, event, at);
  if (event.kind === "opt_out") {
    const current = await tx.student.findUniqueOrThrow({ where: { id: student.id } });
    await optOut(tx, current, sentAt, at);
  }
  return {};
}

async function apply(tx: Tx, source: Source, event: CallbackEvent, at: Date): Promise<Outcome> {
  if (event.kind === "status") return applyStatus(tx, source, event, at);
  if (event.kind !== "identity") return receive(tx, source, event, at);
  const result = await changeIdentity(tx, source, event, at);
  if (result === "conflict") return { failure: "identity_conflict" };
  if (result !== "changed") return {};
  const { schoolId } = source;
  const settled = await retryIdentityConflicts(tx);
  return { jobs: settled.map((callbackId) => ({ schoolId, callbackId })) };
}

export function readCallback(row: { id: string; schoolId: string; payloadEnc: string | null }) {
  if (!row.payloadEnc) throw Error("Missing callback payload");
  const payload = openWhatsapp(row.payloadEnc, row.schoolId, "callback", row.id);
  return callbackEventSchema.parse(JSON.parse(payload));
}

/** Apply one stored event in a single transaction. Return the jobs to add after commit. */
export async function processCallback(
  { schoolId, callbackId: id }: WaInboundJob,
  finalAttempt = false,
): Promise<WaJob[]> {
  const at = now();
  try {
    return await withSchool(schoolId, async (tx) => {
      await lockSchool(tx);
      const row = await tx.whatsappCallback.findFirst({
        where: { id, status: "pending" },
        include: { account: { select: { wabaId: true, displayPhone: true } } },
      });
      if (!row) return [];
      const { failure, jobs = [] } = await apply(tx, row, readCallback(row), at);
      await tx.whatsappCallback.update({
        where: { id },
        data: failure
          ? { status: "failed", errorCode: failure }
          : { status: "processed", processedAt: at, payloadEnc: null },
      });
      return jobs;
    });
  } catch (error) {
    if (finalAttempt)
      await withSchool(schoolId, (tx) =>
        tx.whatsappCallback.updateMany({
          where: { id, status: "pending" },
          data: {
            status: "failed",
            errorCode: error instanceof UnmatchedStatus ? "unmatched_message" : "processing_failed",
          },
        }),
      );
    throw new Error("WhatsApp event failed");
  }
}
