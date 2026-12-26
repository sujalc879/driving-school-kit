import type { Tx } from "@ds/db";
import type { SchoolAccess } from "@ds/shared/contract";
import { instantToExpiryDate, isSchoolReadOnly } from "@ds/shared/schools";

const selection = { id: true, name: true, planStatus: true, planExpiresAt: true } as const;

export async function schoolProfile(tx: Tx, at: Date) {
  const school = await tx.school.findFirstOrThrow({ select: selection });
  return {
    name: school.name,
    readOnly: isSchoolReadOnly(school.planStatus, school.planExpiresAt, at),
  };
}

/** Explain a read-only school. The status can lag behind the date until the nightly job. */
export async function schoolAccess(tx: Tx, at: Date): Promise<SchoolAccess> {
  const { planStatus, planExpiresAt } = await tx.school.findFirstOrThrow({ select: selection });
  if (!isSchoolReadOnly(planStatus, planExpiresAt, at))
    return { readOnly: false, reason: null, lastUsableDate: null };
  if (planStatus === "suspended")
    return { readOnly: true, reason: "suspended", lastUsableDate: null };
  const ended = planExpiresAt && planExpiresAt <= at ? planExpiresAt : null;
  return { readOnly: true, reason: "expired", lastUsableDate: instantToExpiryDate(ended) };
}

export async function renameSchool(tx: Tx, name: string, actorId: string, at: Date) {
  // The guarded tenant transaction already holds the school row lock.
  const before = await tx.school.findFirstOrThrow({ select: { id: true, name: true } });
  await tx.school.update({ where: { id: before.id }, data: { name } });
  await tx.auditLog.create({
    data: {
      schoolId: before.id,
      entityId: before.id,
      entity: "school",
      actorId,
      action: "update",
      at,
      before: { name: before.name },
      after: { name },
    },
  });
  return { name, readOnly: false };
}
