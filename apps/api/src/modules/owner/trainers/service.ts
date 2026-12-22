import type { Tx } from "@ds/db";
import { AppError } from "../../../plugins/errors.js";
import { type Actor, audit, missing, type PageQuery, page, paging } from "../common.js";

const select = {
  id: true,
  name: true,
  phoneE164: true,
  isActive: true,
  _count: { select: { enrollments: { where: { status: "active" as const } } } },
};
function view({
  phoneE164,
  _count,
  ...user
}: {
  phoneE164: string | null;
  _count: { enrollments: number };
  id: string;
  name: string;
  isActive: boolean;
}) {
  return { ...user, phone: phoneE164 ?? missing(), activeEnrollmentCount: _count.enrollments };
}
export async function list(tx: Tx, q: PageQuery) {
  const trainers = await tx.user.findMany({
    where: { role: "trainer" },
    select,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    ...paging(q),
  });
  return page(trainers.map(view), q.limit);
}
type Contact = { name: string; phone: string };
export async function create(tx: Tx, input: Contact, passwordHash: string, who: Actor) {
  const user = await tx.user.create({
    select,
    data: {
      schoolId: who.schoolId,
      role: "trainer",
      name: input.name,
      phoneE164: input.phone,
      passwordHash,
      mustChangePassword: true,
    },
  });
  await audit(tx, who, "trainer", user.id, "create");
  return view(user);
}
export async function edit(tx: Tx, id: string, input: Partial<Contact>, who: Actor) {
  const user = await tx.user.update({
    where: { id, role: "trainer" },
    data: { name: input.name, phoneE164: input.phone },
    select,
  });
  await audit(tx, who, "trainer", user.id, "update", undefined, { fields: Object.keys(input) });
  return view(user);
}
export async function changeAccess(tx: Tx, id: string, who: Actor, passwordHash?: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id=${id}::uuid AND role='trainer' FOR UPDATE`;
  const user = await tx.user.findUniqueOrThrow({
    where: { id, role: "trainer", isActive: true },
    select,
  });
  if (
    !passwordHash &&
    (user._count.enrollments ||
      (await tx.enrollmentLesson.count({
        where: {
          enrollment: { trainerId: id, status: "completed" },
          activeTickId: { not: null },
          completedAt: { gt: new Date(+who.at - 60000) },
        },
      })))
  )
    throw new AppError(
      409,
      "TRAINER_HAS_ACTIVE_STUDENTS",
      "Reassign active students before deactivating this trainer",
    );
  await tx.user.update({
    where: { id },
    data: passwordHash ? { passwordHash, mustChangePassword: true } : { isActive: false },
  });
  await tx.authSession.updateMany({
    where: { userId: id, revokedAt: null },
    data: { revokedAt: who.at },
  });
  await tx.deviceToken.deleteMany({ where: { userId: id } });
  await audit(tx, who, "trainer", id, passwordHash ? "reset_password" : "deactivate");
}
