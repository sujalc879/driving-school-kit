import type { Enrollment, Tx } from "@ds/db";
import { templateVersion, whatsappDigest, whatsappDriverName } from "@ds/integrations/whatsapp";
import { skipReason, type studentMessageTypes } from "@ds/shared";
import type { TemplateName } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { enqueueWhatsapp } from "../../plugins/after-commit.js";

type Delivery = {
  templateName: TemplateName;
  params: Record<string, string | number>;
  relatedType: (typeof studentMessageTypes)[number];
  relatedId: string;
  idempotencyKey: string;
  at: Date;
  /** Wait this long, for example until Undo has ended. */
  delayMs?: number;
  /** A receipt waits for its PDF. The render job publishes it. */
  waitForFile?: boolean;
};

/**
 * Save one message with the event that caused it. It keeps today's recipient, sender and
 * wording. A message that may not be sent now is skipped for good and never held back.
 */
export async function recordDelivery(
  tx: Tx,
  { schoolId, studentId, createdAt: admittedAt }: Enrollment,
  { at, delayMs = 0, waitForFile, templateName, ...event }: Delivery,
) {
  const student = await tx.student.findUniqueOrThrow({ where: { id: studentId } });
  const school = await tx.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: {
      planStatus: true,
      planExpiresAt: true,
      whatsappAccount: { select: { status: true, driver: true, generationId: true } },
    },
  });
  const account = school.whatsappAccount;
  const reason = skipReason(
    student,
    admittedAt,
    account?.status === "connected" && account.driver === whatsappDriverName(),
    !isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
  );
  const sendAfter = new Date(+at + delayMs);
  const { id } = await tx.message.create({
    data: {
      ...event,
      schoolId,
      studentId,
      direction: "out",
      kind: "template",
      templateName,
      templateVersion: templateVersion(templateName),
      attemptNo: 1,
      generationId: account?.generationId,
      recipientDigest: whatsappDigest(student.phoneE164, schoolId, "recipient"),
      status: reason ? "skipped" : "queued",
      skipReason: reason,
      createdAt: at,
      sendAfter,
    },
    select: { id: true },
  });
  if (!reason && !waitForFile)
    enqueueWhatsapp(tx, { schoolId, messageId: id }, delayMs ? sendAfter : undefined);
}
