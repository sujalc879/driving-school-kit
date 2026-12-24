import { type Tx, withSchool } from "@ds/db";
import { FakePush, type PushDriver } from "@ds/integrations/push";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { now } from "@ds/shared/time";
import { z } from "zod";

export const pushSchema = z.strictObject({ schoolId: z.uuid(), eventId: z.uuid() });
const fake = new FakePush();
const kindSchema = z.enum([
  "new_student",
  "schedule_changed",
  "schedule_failed",
  "receipt_failed",
  "report_failed",
  "message_failed",
  "whatsapp_action_needed",
]);
// Alerts about the school's records go only to its owner and only for their own source.
const ownerAlerts: Partial<Record<z.infer<typeof kindSchema>, string>> = {
  schedule_failed: "enrollment",
  receipt_failed: "receipt_file",
  report_failed: "report_export",
  message_failed: "message",
  whatsapp_action_needed: "whatsapp_account",
};
const classAction = z.object({ sessionId: z.uuid(), enrollmentId: z.uuid() });
const assignee = z.object({ trainerId: z.uuid() });

export const claimable = (at: Date) => ({
  OR: [{ status: "pending" }, { status: "processing", claimedAt: { lte: new Date(+at - 120000) } }],
});

async function recipientEvent(tx: Tx, id: string, at: Date) {
  const { recipient, recipientId, kind, school, source } = await tx.pushEvent.findUniqueOrThrow({
    where: { id },
    select: {
      recipientId: true,
      kind: true,
      recipient: { select: { role: true, isActive: true } },
      school: { select: { planStatus: true, planExpiresAt: true } },
      source: {
        select: {
          entity: true,
          entityId: true,
          actorId: true,
          before: true,
          after: true,
          action: true,
        },
      },
    },
  });
  if (
    !recipient.isActive ||
    recipientId === source.actorId ||
    isSchoolReadOnly(school.planStatus, school.planExpiresAt, at)
  )
    return;
  const event = { eventId: id, recipientId, kind: kindSchema.parse(kind) };
  const alertEntity = ownerAlerts[event.kind];
  if (alertEntity) {
    if (recipient.role === "owner" && source.entity === alertEntity && source.action === kind)
      return event;
    return;
  }
  if (recipient.role !== "trainer") return;

  // Calendar pushes are generic. Reassignment sends the former trainer only
  // "schedule_changed", with no details about a student they no longer teach.
  if (kind === "schedule_changed") {
    if (source.entity === "school" || source.entity === "school_holiday") return event;
    if (source.entity === "enrollment" && source.action === "update") {
      const previous = assignee.safeParse(source.before);
      if (previous.success && previous.data.trainerId === recipientId) return event;
      return;
    }
  }
  const assigned = {
    trainerId: recipientId,
    status: "active" as const,
    student: { archivedAt: null },
  };
  if (source.entity === "class_action") {
    const action = classAction.safeParse(source.after);
    if (!action.success || kind !== "schedule_changed") return;
    const { sessionId, enrollmentId } = action.data;
    const current = await tx.classSession.findUnique({
      where: { id: sessionId, enrollmentId, trainerId: recipientId, enrollment: assigned },
      select: { id: true },
    });
    if (current) return event;
  } else if (source.entity === "enrollment") {
    const current = await tx.enrollment.findUnique({
      where: { id: source.entityId, ...assigned },
      select: { id: true },
    });
    if (current) return event;
  }
}

export async function recordPush(
  { schoolId, eventId: id }: z.infer<typeof pushSchema>,
  driver: PushDriver = fake,
  terminal = false,
) {
  const at = now();
  const event = await withSchool(schoolId, async (tx) => {
    const claim = await tx.pushEvent.updateMany({
      where: { id, ...claimable(at) },
      data: { status: "processing", claimedAt: at },
    });
    if (!claim.count) return;
    const scoped = await recipientEvent(tx, id, at);
    if (!scoped)
      await tx.pushEvent.update({ where: { id }, data: { status: "skipped", claimedAt: null } });
    return scoped;
  });
  if (!event) return;
  const finish = (status: "pending" | "recorded" | "failed") =>
    withSchool(schoolId, (tx) =>
      tx.pushEvent.updateMany({
        where: { id, status: "processing", claimedAt: at },
        data: { status, claimedAt: null, recordedAt: status === "recorded" ? now() : null },
      }),
    );
  try {
    await driver.send(event);
  } catch (error) {
    await finish(terminal ? "failed" : "pending");
    throw error;
  }
  await finish("recorded");
}
