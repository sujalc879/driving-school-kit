import { reconcileCalendar, type Tx } from "@ds/db";
import { istDate } from "@ds/shared";
import type { Settings } from "@ds/shared/contract";
import { isSchoolReadOnly } from "@ds/shared/schools";
import { enqueuePush } from "../../../plugins/after-commit.js";
import { type Actor, audit } from "../common.js";
import { renameSchool } from "../school-profile/service.js";
export async function settings(tx: Tx, at: Date) {
  const {
    name,
    phoneE164,
    address,
    logoKey,
    workingDays,
    receiptPrefix,
    planStatus,
    planExpiresAt,
  } = await tx.school.findFirstOrThrow();
  return {
    name,
    address,
    phone: phoneE164,
    hasLogo: !!logoKey,
    workingDays,
    receiptPrefix,
    today: istDate(at),
    readOnly: isSchoolReadOnly(planStatus, planExpiresAt, at),
  };
}
type Edit = Partial<Pick<Settings, "name" | "address" | "phone" | "receiptPrefix" | "workingDays">>;
export async function update(tx: Tx, input: Edit, who: Actor) {
  const { name, phone, address, receiptPrefix, workingDays } = input;
  const previous = workingDays
    ? (await tx.school.findFirstOrThrow({ select: { workingDays: true } })).workingDays
    : null;
  if (name) await renameSchool(tx, name, who.actorId, who.at);
  const fields = Object.keys(input).filter((k) => k !== "name");
  if (fields.length) {
    await tx.school.update({
      where: { id: who.schoolId },
      data: { phoneE164: phone, address, receiptPrefix, workingDays },
    });
    const source = await audit(tx, who, "school", who.schoolId, "update", undefined, { fields });
    if (
      workingDays &&
      previous &&
      (previous.length !== workingDays.length || previous.some((d) => !workingDays.includes(d)))
    ) {
      const affected = await reconcileCalendar(tx, who.actorId, who.at);
      await enqueuePush(tx, source, affected, "schedule_changed");
    }
  }
  return settings(tx, who.at);
}
export async function logoKey(tx: Tx) {
  return (await tx.school.findFirstOrThrow({ select: { logoKey: true } })).logoKey;
}
export async function replaceLogo(tx: Tx, key: string | null, who: Actor) {
  const old = await logoKey(tx);
  if (key !== old) {
    await tx.school.update({ where: { id: who.schoolId }, data: { logoKey: key } });
    await audit(tx, who, "school", who.schoolId, "update", { hasLogo: !!old }, { hasLogo: !!key });
  }
  return old;
}
export async function logoInUse(tx: Tx, key: string) {
  if ((await logoKey(tx)) === key) return true;
  return !!(await tx.receiptFile.findFirst({ where: { logoKey: key }, select: { id: true } }));
}
