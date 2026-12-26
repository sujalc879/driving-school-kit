import type { Tx } from "@ds/db";
import type { WhatsappServer } from "@ds/integrations/whatsapp";
import { studentMessageTypes } from "@ds/shared";
import type { SchoolDetail, SchoolUsage } from "@ds/shared/contract";
import type { Actor } from "../../owner/common.js";
import { whatsappState } from "../../owner/whatsapp/state.js";
import { schoolSelection, summary } from "./service.js";

const days = (at: Date, count: number) => new Date(+at - count * 86_400_000);

async function usage(tx: Tx, at: Date): Promise<SchoolUsage> {
  const month = { gte: days(at, 30) };
  const people = await tx.user.count({ where: { role: "trainer", isActive: true } });
  const messages = await tx.message.groupBy({
    by: ["status"],
    where: { relatedType: { in: [...studentMessageTypes] }, createdAt: month },
    _count: true,
  });
  const sum = (...statuses: string[]) =>
    messages.reduce((total, m) => total + (statuses.includes(m.status) ? m._count : 0), 0);
  // Read the role of each phone's user and nothing else. A push token never leaves the worker.
  const phones = await tx.deviceToken.findMany({
    where: { session: { revokedAt: null, expiresAt: { gt: at } } },
    select: { user: { select: { role: true } } },
  });
  const owners = phones.filter((phone) => phone.user.role === "owner").length;
  const seen = await tx.authSession.aggregate({ _max: { lastUsedAt: true } });
  return {
    trainers: people,
    students: await tx.student.count({ where: { archivedAt: null } }),
    activeEnrollments: await tx.enrollment.count({ where: { status: "active" } }),
    lessons: await tx.enrollmentLesson.count({ where: { completedAt: month } }),
    receipts: await tx.payment.count({ where: { createdAt: month } }),
    messages: {
      sent: sum("sent", "delivered", "read"),
      failed: sum("failed"),
      skipped: sum("skipped"),
    },
    phones: { owner: owners, trainers: phones.length - owners },
    failedPushes: await tx.pushEvent.count({
      where: { status: "failed", createdAt: { gte: days(at, 7) } },
    }),
    lastActiveAt: seen._max.lastUsedAt?.toISOString() ?? null,
  };
}

/**
 * One school for the admin. Call it inside withSchool, never withPlatform: none of these
 * queries names a school, so row security is what keeps other schools out.
 */
export async function schoolDetail(
  tx: Tx,
  who: Actor,
  whatsapp: WhatsappServer,
): Promise<SchoolDetail> {
  const school = await tx.school.findUniqueOrThrow({
    where: { id: who.schoolId },
    select: schoolSelection,
  });
  // The web address, name and plan are the owner's view of the same facts.
  const { webUrl, schoolName, readOnly, ...connection } = await whatsappState(
    tx,
    who,
    whatsapp,
    "",
  );
  return {
    school: summary(school, who.at),
    usage: await usage(tx, who.at),
    whatsapp: connection,
    users: (
      await tx.user.findMany({
        where: { role: { in: ["owner", "trainer"] } },
        orderBy: [{ role: "asc" }, { name: "asc" }, { id: "asc" }],
        take: 200,
        select: { id: true, name: true, role: true, isActive: true },
      })
    ).flatMap(({ role, ...user }) => (role === "admin" ? [] : [{ ...user, role }])),
  };
}
