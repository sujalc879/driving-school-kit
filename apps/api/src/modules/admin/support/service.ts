import { randomUUID } from "node:crypto";
import { type Tx, withPlatform } from "@ds/db";
import type { SessionIdentity, SupportView } from "@ds/shared/contract";
import { missing } from "../../owner/common.js";

const entity = "support_view";
const minutes = 30;

/**
 * Open one school read-only. The audit entry is the permission itself, so nobody can look
 * around without a record of who, when and why. `before` ties it to this sign-in.
 */
export async function startView(
  tx: Tx,
  schoolId: string,
  reason: string,
  session: SessionIdentity,
  at: Date,
): Promise<SupportView> {
  const { name } = await tx.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { name: true },
  });
  const id = randomUUID();
  const expiresAt = new Date(+at + minutes * 60_000).toISOString();
  await tx.auditLog.create({
    data: {
      id,
      schoolId,
      actorId: session.userId,
      at,
      entity,
      entityId: id,
      action: "start",
      before: session.sessionId,
      after: { reason, expiresAt },
    },
  });
  return { id, schoolName: name, expiresAt };
}

/** The start entry of this admin's own view, whether or not it is still open. */
function ownView(tx: Tx, id: string, { userId, sessionId }: SessionIdentity) {
  return tx.auditLog.findFirst({
    where: { id, entity, action: "start", actorId: userId, before: { equals: sessionId } },
    select: { schoolId: true, at: true },
  });
}

/** The school this admin may look at right now, or null. */
export async function openView(tx: Tx, id: string, session: SessionIdentity, at: Date) {
  const view = await ownView(tx, id, session);
  if (!view || +at >= +view.at + minutes * 60_000) return null;
  const { schoolId } = view;
  const end = await tx.auditLog.findFirst({
    where: { schoolId, entity, entityId: id, action: "end" },
    select: { id: true },
  });
  return end ? null : schoolId;
}

/** Leave. A view that already ended needs no second entry. */
export async function endView(tx: Tx, id: string, session: SessionIdentity, at: Date) {
  // Take turns, so that leaving twice at once writes one entry.
  await tx.$queryRaw`SELECT id FROM audit_log WHERE id = ${id}::uuid FOR UPDATE`;
  if (!(await ownView(tx, id, session))) missing();
  const schoolId = await openView(tx, id, session, at);
  if (schoolId)
    await tx.auditLog.create({
      data: { schoolId, actorId: session.userId, at, entity, entityId: id, action: "end" },
    });
}

export const findOpenView = (id: string, session: SessionIdentity, at: Date) =>
  withPlatform((tx) => openView(tx, id, session, at));
