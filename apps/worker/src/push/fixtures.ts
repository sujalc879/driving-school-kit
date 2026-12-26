import { type Prisma, withSchool } from "@ds/db";
import { makePhone } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { now } from "@ds/shared/time";
import { deliverPush } from "./deliver.js";

/**
 * Give everyone in the school a phone, deliver one event and list what reached whom. An
 * empty list therefore means that the event was refused, not that a phone was missing.
 */
export async function delivered(schoolId: string, eventId: string) {
  await withSchool(schoolId, async (tx) => {
    const people = await tx.user.findMany({
      select: { id: true },
      where: { deviceTokens: { none: {} } },
    });
    for (const { id: userId } of people)
      await makePhone(tx, { schoolId, userId }, now(), `phone-${userId}`);
  });
  const driver = new FakePush();
  await deliverPush({ schoolId, eventId }, driver, false);
  return [...driver.records.values()].flatMap(({ devices, kind, title, body }) =>
    devices.map(({ token }) => ({ to: token.replace("phone-", ""), kind, title, body })),
  );
}

type Source = Omit<Prisma.AuditLogUncheckedCreateInput, "schoolId">;
/** Save an event the way the API and the other workers do. */
export function addEvent(schoolId: string, recipientId: string, kind: string, source: Source) {
  return withSchool(schoolId, async (tx) => {
    const { id: sourceId } = await tx.auditLog.create({
      data: { at: now(), ...source, schoolId },
    });
    const { id } = await tx.pushEvent.create({
      data: { schoolId, recipientId, sourceId, kind, createdAt: now() },
    });
    return id;
  });
}
export const readEvent = (schoolId: string, id: string) =>
  withSchool(schoolId, (tx) => tx.pushEvent.findUniqueOrThrow({ where: { id } }));
