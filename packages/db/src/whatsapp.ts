import { studentMessageTypes } from "@ds/shared";
import { type Tx, withUnscopedUser } from "./client.js";
import type { Prisma } from "./generated/prisma/client.js";

// Meta names a school only by its phone number ID (RESEARCH_NOTES §1.1). Call this
// after verifying the signature, then recheck the account under withSchool.
export async function findSchoolForWhatsapp(phoneNumberId: string): Promise<string | null> {
  const [row] = await withUnscopedUser(
    (tx) =>
      tx.$queryRaw<{ schoolId: string | null }[]>`
      SELECT public.whatsapp_find_school(${phoneNumberId}) AS "schoolId"`,
  );
  return row?.schoolId ?? null;
}

/** Stop student messages that were never handed to Meta. Historical rows are left alone. */
export function skipDeliveries(tx: Tx, where: Prisma.MessageWhereInput, reason: string) {
  return tx.message.updateMany({
    where: {
      AND: [
        where,
        {
          relatedType: { in: [...studentMessageTypes] },
          status: "queued",
          dispatchStartedAt: null,
        },
      ],
    },
    data: { status: "skipped", skipReason: reason, claimId: null, claimedAt: null },
  });
}

/** A corrected identity can settle events that were ambiguous. Return their IDs to process. */
export async function retryIdentityConflicts(tx: Tx) {
  const rows = await tx.whatsappCallback.updateManyAndReturn({
    where: { status: "failed", errorCode: "identity_conflict" },
    data: { status: "pending", errorCode: null },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}
