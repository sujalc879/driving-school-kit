import { effectiveSlot, retryIdentityConflicts, type Student, studentList, type Tx } from "@ds/db";
import { dateOnly, istDate } from "@ds/shared";
import type { StudentDetail, StudentEdit, StudentInput } from "@ds/shared/contract";
import { today } from "@ds/shared/time";
import { enqueueWhatsapp } from "../../../plugins/after-commit.js";
import { type Actor, audit, invalid, missing, page } from "../common.js";
import { studentAt, type studentListQuerySchema } from "./schema.js";

export function studentData(input: StudentInput, at: Date, old?: Student) {
  const parsed = studentAt(istDate(at)).safeParse(input);
  if (!parsed.success) invalid(parsed.error.issues[0]?.message ?? "Invalid student details");
  const s = parsed.data;
  const samePhone = old?.phoneE164 === s.phone;
  const sameGuardian =
    old?.guardianName === s.guardianName && old?.guardianPhoneE164 === s.guardianPhone;
  if (s.guardianConsent && (!s.guardianName || !s.guardianPhone))
    invalid("Enter guardian name and phone");
  return {
    name: s.name,
    phoneE164: s.phone,
    dob: new Date(s.dob),
    address: s.address ?? null,
    whatsappOptIn: s.whatsappOptIn,
    optInAt: s.whatsappOptIn ? (samePhone && old?.whatsappOptIn ? (old.optInAt ?? at) : at) : null,
    guardianName: s.guardianName ?? null,
    guardianPhoneE164: s.guardianPhone ?? null,
    guardianConsentAt: s.guardianConsent
      ? sameGuardian && old?.guardianConsentAt
        ? old.guardianConsentAt
        : at
      : null,
  };
}
export async function list(tx: Tx, q: ReturnType<typeof studentListQuerySchema.parse>) {
  if (q.courseId)
    await tx.course.findUniqueOrThrow({ where: { id: q.courseId }, select: { id: true } });
  if (q.trainerId)
    await tx.user.findUniqueOrThrow({
      where: { id: q.trainerId, role: "trainer" },
      select: { id: true },
    });
  return page(await studentList(tx, q), q.limit);
}
const stamp = (d: Date | null) => d?.toISOString() ?? null;
export async function detail(tx: Tx, id: string): Promise<StudentDetail> {
  // Read each relation in order on the transaction's single Postgres connection.
  const s = await tx.student.findUniqueOrThrow({ where: { id } });
  const rows = await tx.enrollment.findMany({
    where: { studentId: id },
    orderBy: { createdAt: "desc" },
    include: {
      slotChanges: true,
      lessons: { orderBy: { seq: "asc" }, select: { seq: true, title: true, completedAt: true } },
    },
  });
  const trainers = await tx.user.findMany({
    where: { id: { in: rows.map((e) => e.trainerId) } },
    select: { id: true, name: true },
  });
  const courses = await tx.course.findMany({
    where: { id: { in: rows.map((e) => e.courseId) } },
    select: { id: true, name: true },
  });
  const payments = await tx.payment.findMany({
    where: { enrollmentId: { in: rows.map((e) => e.id) } },
    select: { enrollmentId: true, status: true, amountPaise: true },
  });
  const enrollments = rows.map((e) => ({
    id: e.id,
    courseId: e.courseId,
    courseName: courses.find((c) => c.id === e.courseId)?.name ?? missing(),
    trainerId: e.trainerId,
    trainerName: trainers.find((t) => t.id === e.trainerId)?.name ?? missing(),
    status: e.status,
    startDate: dateOnly(e.startDate),
    slotStart: effectiveSlot(e.slotStart, e.slotChanges, today()),
    slotMinutes: e.slotMinutes,
    feePaise: e.feePaise,
    discountPaise: e.discountPaise,
    balancePaise:
      e.feePaise -
      e.discountPaise -
      payments
        .filter((p) => p.enrollmentId === e.id && p.status === "valid")
        .reduce((total, p) => total + p.amountPaise, 0),
    lessons: e.lessons.map((l) => ({ ...l, completedAt: stamp(l.completedAt) })),
  }));
  return {
    id,
    name: s.name,
    phone: s.phoneE164,
    archivedAt: stamp(s.archivedAt),
    hasPaymentHistory: payments.length > 0,
    dob: dateOnly(s.dob),
    address: s.address,
    guardianName: s.guardianName,
    guardianPhone: s.guardianPhoneE164,
    guardianConsentAt: stamp(s.guardianConsentAt),
    whatsappOptIn: s.whatsappOptIn,
    optInAt: stamp(s.optInAt),
    optedOutAt: stamp(s.optedOutAt),
    enrollments,
    balancePaise: enrollments.reduce((sum, e) => sum + e.balancePaise, 0),
  };
}
export async function edit(tx: Tx, id: string, patch: StudentEdit, who: Actor) {
  const { confirmNewPhone, confirmNewGuardian, ...input } = patch;
  const old = await tx.student.findUniqueOrThrow({ where: { id, archivedAt: null } });
  const merged = {
    name: old.name,
    phone: old.phoneE164,
    dob: dateOnly(old.dob),
    address: old.address,
    guardianName: old.guardianName,
    guardianPhone: old.guardianPhoneE164,
    guardianConsent: !!old.guardianConsentAt,
    whatsappOptIn: old.whatsappOptIn,
    ...input,
  };
  if (merged.guardianName !== old.guardianName || merged.guardianPhone !== old.guardianPhoneE164)
    merged.guardianConsent = !!confirmNewGuardian && !!input.guardianConsent;
  if (merged.phone !== old.phoneE164)
    merged.whatsappOptIn = !!confirmNewPhone && !!input.whatsappOptIn;
  const data = studentData(merged, who.at, old);
  const newPhone = data.phoneE164 !== old.phoneE164;
  await tx.student.update({
    where: { id },
    data: { ...data, ...(newPhone ? { waUserId: null, waWabaId: null } : {}) },
  });
  if (newPhone)
    // The correction may explain WhatsApp events that pointed to two people.
    for (const callbackId of await retryIdentityConflicts(tx))
      enqueueWhatsapp(tx, { schoolId: who.schoolId, callbackId });
  await audit(tx, who, "student", id, "update", undefined, { fields: Object.keys(input) });
  return detail(tx, id);
}
