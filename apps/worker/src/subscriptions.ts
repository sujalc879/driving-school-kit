import { type Prisma, withSchool } from "@ds/db";
import { instantToExpiryDate } from "@ds/shared/schools";
import { now } from "@ds/shared/time";
import { eachSchool } from "./paging.js";
import { lockSchool, recordChange } from "./whatsapp/records.js";

/**
 * Record that a plan ended. The API has refused writes since the cutoff, so a late or
 * repeated run changes nothing for the school. A suspended school stays suspended.
 */
export async function expireSchools(at = now()) {
  const due = {
    planStatus: { in: ["trial", "active"] },
    planExpiresAt: { lte: at },
  } satisfies Prisma.SchoolWhereInput;
  const errors: unknown[] = [];
  const expire = (schoolId: string) =>
    withSchool(schoolId, async (tx) => {
      // The admin may be extending or suspending this plan right now.
      await lockSchool(tx);
      const school = await tx.school.findFirst({
        where: due,
        select: { planStatus: true, planExpiresAt: true },
      });
      if (!school) return;
      const expiryDate = instantToExpiryDate(school.planExpiresAt);
      await tx.school.update({ where: { id: schoolId }, data: { planStatus: "expired" } });
      await recordChange(tx, {
        schoolId,
        entity: "school",
        entityId: schoolId,
        action: "expire",
        before: { planStatus: school.planStatus, expiryDate },
        after: { planStatus: "expired", expiryDate },
        at,
      });
    });
  await eachSchool(async (schoolId) => {
    await expire(schoolId).catch((error) => errors.push(error));
  }, due);
  if (errors.length) throw new AggregateError(errors, "Subscription expiry is incomplete");
}
