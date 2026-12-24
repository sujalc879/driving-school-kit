import type { Prisma, Tx } from "@ds/db";

/** A claim older than two minutes belongs to a worker that stopped. */
export const staleBefore = (at: Date) => new Date(+at - 120_000);

/** Serialize with owner edits, sends and other events for this school. */
export async function lockSchool(tx: Tx) {
  await tx.$queryRaw`SELECT id FROM schools FOR UPDATE`;
}

type Change = {
  schoolId: string;
  entity: string;
  entityId: string;
  action: string;
  before?: Prisma.InputJsonObject;
  after?: Prisma.InputJsonObject;
  at: Date;
};

/** Record an automated change. It has no actor. */
export function recordChange(tx: Tx, change: Change) {
  return tx.auditLog.create({ data: change, select: { id: true } });
}

/** Record a problem and tell the owner. The push worker picks the event up after commit. */
export async function alertOwner(
  tx: Tx,
  change: Change & { action: "message_failed" | "whatsapp_action_needed" },
) {
  const { id: sourceId } = await recordChange(tx, change);
  const owner = await tx.user.findFirst({
    where: { role: "owner", isActive: true },
    select: { id: true },
  });
  if (owner)
    await tx.pushEvent.create({
      data: {
        schoolId: change.schoolId,
        sourceId,
        recipientId: owner.id,
        kind: change.action,
        createdAt: change.at,
      },
    });
}
