import { createHash } from "node:crypto";
import { type ClassSession, changeSession, effectiveSlot, rescheduleSlots, type Tx } from "@ds/db";
import { istDate } from "@ds/shared";
import type { Change, SessionIdentity, SlotSearch, Source } from "@ds/shared/contract";
import { enqueuePush } from "../../plugins/after-commit.js";
import { AppError } from "../../plugins/errors.js";
import { invalid, missing } from "../owner/common.js";
import { lockEnrollment, priorRequest } from "../trainer/request.js";
import { assigned, visible } from "../trainer/service.js";
import { actionResultSchema } from "./schema.js";

type Action = Change | (Source & { action: "absent" });
function stale(): never {
  throw new AppError(
    409,
    "SESSION_CHANGED",
    "This class changed. Refresh the schedule and try again.",
  );
}
async function source(tx: Tx, id: string, session: SessionIdentity) {
  const row = await tx.classSession.findUniqueOrThrow({
    where: { id, trainerId: assigned(session), enrollment: visible(session) },
    include: { enrollment: { select: { trainerId: true, status: true } } },
  });
  if (
    row.trainerId !== row.enrollment.trainerId ||
    (session.role === "trainer" && row.status === "needs_attention")
  )
    missing();
  return row;
}
function checkClass(
  row: ClassSession & { enrollment: { status: string } },
  action: Action["action"],
  at: Date,
) {
  if (row.enrollment.status !== "active") stale();
  if (row.status === "needs_attention") {
    if (action !== "move" && action !== "cancel") invalid("Move or cancel the clash");
    return;
  }
  if (row.status !== "scheduled" || istDate(row.startsAt) < istDate(at)) stale();
  if (action === "absent" && istDate(row.startsAt) !== istDate(at))
    invalid("Only today's classes can be marked absent");
}
export async function availableChanges(
  tx: Tx,
  id: string,
  q: SlotSearch,
  session: SessionIdentity,
  clock: () => Date,
) {
  const row = await source(tx, id, session);
  const at = clock();
  checkClass(row, q.mode, at);
  return rescheduleSlots(tx, row, q, at);
}
export async function saveChange(
  tx: Tx,
  id: string,
  input: Action,
  session: SessionIdentity,
  clock: () => Date,
) {
  // The school write lock is already held. Recheck the current assignment
  // even on replay and lock in enrollment, class order.
  const row = await source(tx, id, session);
  const { schoolId, enrollmentId, trainerId } = row;
  const enrollment = await lockEnrollment(tx, enrollmentId, session);
  await tx.$queryRaw`SELECT id FROM class_sessions WHERE id=${id}::uuid AND trainer_id=${trainerId}::uuid FOR UPDATE`;
  const actorId = session.userId,
    entity = "class_action",
    entityId = input.clientRequestId;
  // A cancellation reason may contain contact information. Store it only on the class.
  const intent = createHash("sha256").update(JSON.stringify({ id, input })).digest("hex");
  const prior = await priorRequest(tx, entityId, entity, actorId, intent);
  if (prior) return actionResultSchema.parse(prior.after);
  const at = clock();
  if (+row.startsAt !== Date.parse(input.expectedStartsAt)) stale();
  checkClass(row, input.action, at);
  if (input.action === "daily") {
    const changes = await tx.enrollmentSlotChange.findMany({
      where: { enrollmentId },
      select: { effectiveOn: true, slotStart: true },
    });
    if (effectiveSlot(enrollment.slotStart, changes, input.effectiveOn) !== input.expectedSlot)
      stale();
  }
  const changed = await changeSession(tx, id, input, { actorId, at });
  const result = { enrollmentId, sessionId: id };
  const log = await tx.auditLog.create({
    data: {
      schoolId,
      actorId,
      at,
      entity,
      entityId,
      action: input.action,
      before: intent,
      after: result,
    },
  });
  if (changed && session.role === "owner")
    await enqueuePush(tx, log.id, trainerId, "schedule_changed");
  return result;
}
