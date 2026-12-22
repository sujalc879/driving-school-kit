import type { Enrollment, Tx } from "@ds/db";
import type { SessionIdentity } from "@ds/shared/contract";
import { AppError } from "../../plugins/errors.js";
import { missing } from "../owner/common.js";
import { visible } from "./service.js";

export async function lockEnrollment(
  tx: Tx,
  id: string,
  session: SessionIdentity,
): Promise<Enrollment> {
  const trainer = session.role === "trainer" ? session.userId : null;
  const locked = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM enrollments WHERE id=${id}::uuid AND (${trainer}::uuid IS NULL OR trainer_id=${trainer}::uuid) FOR UPDATE`;
  if (!locked.length) missing();
  return tx.enrollment.findUniqueOrThrow({
    where: { id, ...visible(session), trainer: { isActive: true } },
  });
}
// All requests run under the tenant write lock. Only the original actor and exact
// validated operation can reuse a receipt. Always authorize the target first.
export async function priorRequest(
  tx: Tx,
  entityId: string,
  entity: string,
  actorId: string,
  intent: string,
) {
  const prior = await tx.auditLog.findFirst({
    where: { entityId, entity: { in: ["lesson_tick", "class_action"] } },
  });
  if (prior && (prior.actorId !== actorId || prior.entity !== entity || prior.before !== intent))
    throw new AppError(409, "REQUEST_CONFLICT", "This request ID was already used");
  return prior;
}
