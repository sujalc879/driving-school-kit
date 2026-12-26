import type { Tx } from "@ds/db";
import { templateDefinitions } from "@ds/integrations/whatsapp";
import type { AdminTemplates } from "@ds/shared/contract";

/** The wording that ships with the code, and where Meta has not approved it. */
export async function templateOverview(tx: Tx): Promise<AdminTemplates> {
  // A school that disconnected keeps its rows, but nobody can act on them.
  const where = { school: { whatsappAccount: { status: { not: "disconnected" as const } } } };
  const groups = await tx.whatsappTemplate.groupBy({
    by: ["name", "status"],
    where,
    _count: true,
  });
  const items = [];
  for (const { name, language, version, text, document } of templateDefinitions) {
    const count = (status: string) =>
      groups.find((group) => group.name === name && group.status === status)?._count ?? 0;
    const open = await tx.whatsappTemplate.findMany({
      where: { ...where, name, status: { not: "approved" } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 100,
      select: {
        schoolId: true,
        status: true,
        rejectReason: true,
        school: { select: { name: true } },
      },
    });
    items.push({
      name,
      language,
      version,
      text,
      hasReceipt: document,
      counts: {
        pending: count("pending"),
        approved: count("approved"),
        rejected: count("rejected"),
        paused: count("paused"),
        disabled: count("disabled"),
      },
      open: open.map(({ schoolId, status, rejectReason, school }) => ({
        schoolId,
        schoolName: school.name,
        status,
        reason: rejectReason,
      })),
    });
  }
  return { items };
}
