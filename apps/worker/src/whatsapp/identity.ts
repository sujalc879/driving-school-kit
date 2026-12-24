import { type Student, skipDeliveries, type Tx } from "@ds/db";
import type { CallbackEvent } from "@ds/integrations/whatsapp";
import { isOptOut } from "@ds/shared";
import type { WaJob } from "@ds/shared/contract";
import { recordChange } from "./records.js";

export type Person = Pick<CallbackEvent, "wabaId" | "phone" | "userId">;
/** The stored event, with the business that is connected now. */
export type Source = {
  schoolId: string;
  generationId: string;
  account: { wabaId: string | null; displayPhone: string | null };
};
/** An event with a failure keeps its payload and blocks any send it could affect. */
export type Outcome = { failure?: string; jobs?: WaJob[] };

const holder = (tx: Tx, waWabaId: string, waUserId: string) =>
  tx.student.findFirst({
    where: { waWabaId, waUserId },
    orderBy: { archivedAt: { sort: "desc", nulls: "first" } },
  });

/**
 * Find the student behind an event from the phone, the business-scoped ID or both
 * (RESEARCH_NOTES §1.8). Report a conflict when they name different people. An archived
 * record gives way to a current one.
 */
export async function matchStudent(tx: Tx, { wabaId, phone, userId }: Person) {
  const byPhone = phone ? await tx.student.findFirst({ where: { phoneE164: phone } }) : null;
  const byUser = userId ? await holder(tx, wabaId, userId) : null;
  if (byPhone && byUser && byPhone.id !== byUser.id && !byPhone.archivedAt && !byUser.archivedAt)
    return { student: null, conflicts: [byPhone, byUser] };
  const student = byUser && (!byPhone || byPhone.archivedAt) ? byUser : (byPhone ?? byUser);
  if (student && userId && student.waWabaId === wabaId && student.waUserId !== userId)
    return { student: null, conflicts: [student] };
  return { student, conflicts: [] };
}

/** Keep the first opt-out time and cancel everything that has not been handed to Meta. */
export async function optOut(tx: Tx, student: Student, since: Date, at: Date) {
  const { id, schoolId } = student;
  if (!student.optedOutAt) {
    await tx.student.update({ where: { id }, data: { optedOutAt: since < at ? since : at } });
    await recordChange(tx, {
      schoolId,
      entity: "student",
      entityId: id,
      action: "update",
      after: { optedOut: true },
      at,
    });
  }
  await skipDeliveries(tx, { studentId: id }, "opted_out");
}

/**
 * This person may have sent STOP while only their ID was known. Once the ID is linked to a
 * student, it counts from then, unless the student gave consent afterwards.
 */
async function applyEarlierStop(
  tx: Tx,
  generationId: string,
  student: Student,
  userId: string,
  at: Date,
) {
  const earlier = await tx.message.findMany({
    where: { direction: "in", studentId: null, generationId, waUserId: userId },
    orderBy: { createdAt: "asc" },
    select: { body: true, createdAt: true },
  });
  const stop = earlier.find(
    (m) => m.body && isOptOut(m.body) && !(student.optInAt && student.optInAt > m.createdAt),
  );
  if (stop) await optOut(tx, student, stop.createdAt, at);
}

export async function learnIdentity(
  tx: Tx,
  { schoolId, generationId, account }: Source,
  student: Student,
  { wabaId, userId }: Person,
  at: Date,
) {
  if (!userId || student.archivedAt || wabaId !== account.wabaId || student.waWabaId === wabaId)
    return;
  const { id } = student;
  await tx.student.update({ where: { id }, data: { waUserId: userId, waWabaId: wabaId } });
  await recordChange(tx, {
    schoolId,
    entity: "student",
    entityId: id,
    action: "update",
    after: { fields: ["whatsappIdentity"] },
    at,
  });
  await applyEarlierStop(tx, generationId, student, userId, at);
}

/** Meta replaced a person's ID. Move it from the old ID only, never by guessing from a phone. */
export async function changeIdentity(
  tx: Tx,
  { schoolId, generationId }: Source,
  event: Extract<CallbackEvent, { kind: "identity" }>,
  at: Date,
): Promise<"changed" | "conflict" | undefined> {
  const { wabaId, userId, previousUserId } = event;
  if (!userId) return;
  // Keep a STOP that arrived before this person could be matched.
  await tx.message.updateMany({
    where: { direction: "in", studentId: null, generationId, waUserId: previousUserId },
    data: { waUserId: userId },
  });
  const student = await holder(tx, wabaId, previousUserId);
  if (!student || student.archivedAt) return;
  const other = await holder(tx, wabaId, userId);
  if (other && other.id !== student.id && !other.archivedAt) return "conflict";
  await tx.student.update({ where: { id: student.id }, data: { waUserId: userId } });
  await recordChange(tx, {
    schoolId,
    entity: "student",
    entityId: student.id,
    action: "update",
    after: { fields: ["whatsappIdentity"] },
    at,
  });
  await tx.message.create({
    data: {
      schoolId,
      generationId,
      studentId: student.id,
      direction: "in",
      kind: "system",
      status: "delivered",
      body: "user_changed_user_id",
      waMessageId: event.id,
      waUserId: userId,
      createdAt: new Date(event.at),
    },
  });
  await applyEarlierStop(tx, generationId, student, userId, at);
  return "changed";
}
