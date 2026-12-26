import { effectiveSlot, type Prisma, type Tx } from "@ds/db";
import { dateOnly, formatDate, formatSlot, formatTime, istDate, templateLabel } from "@ds/shared";
import { type PushKind, pushKindSchema, templateNameSchema } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { z } from "zod";

export type PushText = { title: string; body: string };
type Skip = { skip: string };

export const pushFields = {
  recipientId: true,
  kind: true,
  recipient: { select: { role: true, isActive: true } },
  school: { select: { planStatus: true, planExpiresAt: true } },
  source: {
    select: {
      entity: true,
      entityId: true,
      actorId: true,
      action: true,
      before: true,
      after: true,
      at: true,
    },
  },
} satisfies Prisma.PushEventSelect;
type Event = Prisma.PushEventGetPayload<{ select: typeof pushFields }>;

// Names are the school's own text. Keep a push short.
const short = (name: string) => (name.length > 60 ? `${name.slice(0, 59)}…` : name);
const classTime = (startsAt: Date) =>
  `${formatDate(istDate(startsAt))}, ${formatTime(startsAt.toISOString())}`;

// Alerts about the school's records go only to its owner and only for their own source.
const ownerAlerts = {
  schedule_failed: "enrollment",
  receipt_failed: "receipt_file",
  report_failed: "report_export",
  message_failed: "message",
  whatsapp_action_needed: "whatsapp_account",
} as const;
type OwnerAlert = keyof typeof ownerAlerts;
const isOwnerAlert = (kind: PushKind): kind is OwnerAlert => kind in ownerAlerts;

/** What an owner sees on a locked phone. No amount, phone number or reason. */
async function ownerText(tx: Tx, kind: OwnerAlert, id: string): Promise<PushText> {
  switch (kind) {
    case "message_failed": {
      const message = await tx.message.findUnique({
        where: { id },
        select: { templateName: true, student: { select: { name: true } } },
      });
      const template = templateNameSchema.safeParse(message?.templateName);
      const what = template.success ? templateLabel[template.data] : "One message";
      const student = message?.student ? ` for ${short(message.student.name)}` : "";
      return { title: "WhatsApp message needs attention", body: `${what}${student}` };
    }
    case "whatsapp_action_needed":
      return {
        title: "WhatsApp needs attention",
        body: "Messages to students may not go out. Open WhatsApp settings.",
      };
    case "receipt_failed": {
      const file = await tx.receiptFile.findUnique({
        where: { id },
        select: { payment: { select: { receiptNo: true } } },
      });
      const receipt = file ? `receipt ${file.payment.receiptNo}` : "one receipt";
      return { title: "Receipt needs attention", body: `The PDF of ${receipt} is not available.` };
    }
    case "report_failed":
      return {
        title: "Report needs attention",
        body: "The fee report could not be exported. Try again.",
      };
    case "schedule_failed": {
      const enrollment = await tx.enrollment.findUnique({
        where: { id },
        select: { student: { select: { name: true } } },
      });
      const student = enrollment ? short(enrollment.student.name) : "one student";
      return {
        title: "Schedule needs attention",
        body: `Classes for ${student} could not be planned.`,
      };
    }
  }
}

const classAction = z.object({ sessionId: z.uuid(), enrollmentId: z.uuid() });
const assignee = z.object({ trainerId: z.uuid() });
const newSlot = z.object({ slotStart: z.string().regex(/^\d\d:\d\d$/), effectiveOn: z.iso.date() });
const moved: PushText = { title: "Schedule changed", body: "Open the app to see your classes." };

/** The daily time that this very change set. Its audit entry has the same actor and time. */
async function dailyTime(tx: Tx, enrollmentId: string, { actorId, at }: Event["source"]) {
  const entry = await tx.auditLog.findFirst({
    where: { entity: "enrollment_slot_change", actorId, at },
    select: { entityId: true, after: true },
  });
  const slot = newSlot.safeParse(entry?.after);
  const change = { id: entry?.entityId ?? "", enrollmentId };
  if (!entry || !slot.success || !(await tx.enrollmentSlotChange.count({ where: change }))) return;
  return `daily ${formatSlot(slot.data.slotStart)} from ${formatDate(slot.data.effectiveOn)}`;
}

/**
 * What a trainer sees. These queries never select a fee, payment or balance, and a
 * student's name appears only while this trainer still teaches them.
 */
async function trainerText(
  tx: Tx,
  kind: "new_student" | "schedule_changed",
  trainerId: string,
  source: Event["source"],
  at: Date,
): Promise<PushText | Skip> {
  if (kind === "schedule_changed") {
    if (source.entity === "school" || source.entity === "school_holiday")
      return {
        title: "Schedule changed",
        body: "The school changed its holidays or working days. Check your classes.",
      };
    // Tell a former trainer nothing about a student they no longer teach.
    if (source.entity === "enrollment" && source.action === "update") {
      const previous = assignee.safeParse(source.before);
      const former = previous.success && previous.data.trainerId === trainerId;
      return former ? moved : { skip: "not_for_recipient" };
    }
  }
  const assigned = { trainerId, status: "active" as const, student: { archivedAt: null } };
  if (source.entity === "class_action" && kind === "schedule_changed") {
    const action = classAction.safeParse(source.after);
    if (!action.success) return { skip: "not_for_recipient" };
    const { sessionId, enrollmentId } = action.data;
    const current = await tx.classSession.findUnique({
      where: { id: sessionId, enrollmentId, trainerId, enrollment: assigned },
      select: {
        startsAt: true,
        status: true,
        enrollment: { select: { student: { select: { name: true } } } },
      },
    });
    if (!current) return { skip: "no_longer_assigned" };
    const student = short(current.enrollment.student.name);
    if (source.action === "daily") {
      const daily = await dailyTime(tx, enrollmentId, source);
      return { title: "New daily time", body: `${student}, ${daily ?? "open the app to see it"}` };
    }
    // Describe the class as it is now. A later change may already have cancelled it.
    const title = current.status === "cancelled" ? "Class cancelled" : "Class moved";
    return { title, body: `${student}, ${classTime(current.startsAt)}` };
  }
  if (source.entity !== "enrollment") return { skip: "not_for_recipient" };
  const current = await tx.enrollment.findUnique({
    where: { id: source.entityId, ...assigned },
    select: {
      startDate: true,
      slotStart: true,
      slotChanges: { select: { effectiveOn: true, slotStart: true } },
      student: { select: { name: true } },
    },
  });
  if (!current) return { skip: "no_longer_assigned" };
  const student = short(current.student.name);
  if (kind === "schedule_changed")
    return { title: "Schedule changed", body: `The classes of ${student} were planned again.` };
  const start = dateOnly(current.startDate);
  const today = istDate(at);
  // Say when the course starts only while that is still ahead.
  const upcoming = start >= today;
  const slot = effectiveSlot(current.slotStart, current.slotChanges, upcoming ? start : today);
  const from = upcoming ? ` from ${formatDate(start)}` : "";
  return { title: "New student", body: `${student}, daily ${formatSlot(slot)}${from}` };
}

/** Decide again whether this person may still be told, and find the words. */
export async function pushContent(tx: Tx, event: Event, at: Date): Promise<PushText | Skip> {
  const { recipient, recipientId, school, source } = event;
  if (!recipient.isActive) return { skip: "recipient_inactive" };
  if (recipientId === source.actorId) return { skip: "own_change" };
  if (isSchoolReadOnly(school.planStatus, school.planExpiresAt, at))
    return { skip: "school_read_only" };
  const kind = pushKindSchema.parse(event.kind);
  if (isOwnerAlert(kind)) {
    const matches = source.entity === ownerAlerts[kind] && source.action === kind;
    if (recipient.role !== "owner" || !matches) return { skip: "not_for_recipient" };
    return ownerText(tx, kind, source.entityId);
  }
  if (recipient.role !== "trainer") return { skip: "not_for_recipient" };
  return trainerText(tx, kind, recipientId, source, at);
}
