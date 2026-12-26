import { type Tx, type WhatsappAccount, withSchool } from "@ds/db";
import { type Health, type WhatsappDriver, WhatsappError } from "@ds/integrations/whatsapp";
import type { WaHealthJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { credentials } from "./account.js";
import { saveTemplates } from "./connect.js";
import { alertOwner, lockSchool, recordChange } from "./records.js";

type Assessment = { status: "connecting" | "connected" | "action_needed"; reason: string | null };

/**
 * Decide the status from evidence only. A first connection waits for its checklist. After
 * that, anything missing is a problem. RESEARCH_NOTES §1.3 and Architecture flow H.
 */
export function assess(
  account: Pick<WhatsappAccount, "connectedAt" | "testPassedAt">,
  { numberReady, quality, templates, billing }: Health,
): Assessment {
  const refused = templates.find((t) => t.status !== "approved" && t.status !== "pending");
  if (refused) return { status: "action_needed", reason: `template_${refused.status}` };
  if (quality === "RED") return { status: "action_needed", reason: "quality_low" };
  const missing =
    !templates.length || templates.some((t) => t.status === "pending")
      ? "templates_pending"
      : billing !== "confirmed"
        ? `billing_${billing}`
        : !numberReady
          ? "number_not_ready"
          : !account.testPassedAt
            ? "test_pending"
            : null;
  if (!missing) return { status: "connected", reason: null };
  return { status: account.connectedAt ? "action_needed" : "connecting", reason: missing };
}

// Definite answers from Meta that the current access no longer works.
function lostAccess(code: string) {
  if (code === "meta_190") return "token_revoked";
  if (code === "phone_mismatch" || code === "account_mismatch") return "number_missing";
  return "access_lost";
}

/** Check a new connection often at first and then less, up to every half hour. */
function nextCheck({ status }: Assessment, since: Date, at: Date) {
  const minutes = Math.min(30, Math.max(1, (+at - +since) / 120_000));
  // The hourly schedule covers settled accounts. This is the fallback if it is lost.
  return new Date(+at + (status === "connecting" ? minutes : 65) * 60_000);
}

async function save(
  tx: Tx,
  account: WhatsappAccount,
  next: Assessment,
  facts: Partial<Pick<Health, "quality" | "billing">>,
  since: Date,
  at: Date,
) {
  const { id, schoolId } = account;
  const quality = facts.quality === undefined ? account.qualityRating : facts.quality;
  const billing = facts.billing ?? account.billingStatus;
  await tx.whatsappAccount.update({
    where: { id },
    data: {
      status: next.status,
      statusReason: next.reason,
      qualityRating: quality,
      billingStatus: billing,
      connectedAt: account.connectedAt ?? (next.status === "connected" ? at : null),
      lastCheckedAt: at,
      healthDueAt: nextCheck(next, since, at),
    },
  });
  const before = {
    status: account.status,
    reason: account.statusReason,
    quality: account.qualityRating,
    billing: account.billingStatus,
  };
  const after = { status: next.status, reason: next.reason, quality, billing };
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const change = { schoolId, entity: "whatsapp_account", entityId: id, before, after, at };
  const problem =
    next.status === "action_needed" &&
    (before.status !== "action_needed" || before.reason !== next.reason);
  if (problem) await alertOwner(tx, { ...change, action: "whatsapp_action_needed" });
  else await recordChange(tx, { ...change, action: "update" });
}

/** Read the connection's health. A check that can't get an answer changes nothing. */
export async function checkHealth(
  { schoolId, accountId: id }: WaHealthJob,
  driver: WhatsappDriver,
  finalAttempt: boolean,
) {
  const where = { id, driver: driver.name, status: { not: "disconnected" as const } };
  const account = await withSchool(schoolId, (tx) =>
    tx.whatsappAccount.findFirst({
      where,
      include: { generation: { select: { stage: true } } },
    }),
  );
  // The sign-up job is still subscribing, registering or creating templates.
  if (!account || ["bound", "subscribed", "registered"].includes(account.generation?.stage ?? ""))
    return;
  /** Apply a result only to the connection it describes. */
  const apply = (
    work: (tx: Tx, current: WhatsappAccount, since: Date, at: Date) => Promise<void>,
  ) =>
    withSchool(schoolId, async (tx) => {
      await lockSchool(tx);
      const current = await tx.whatsappAccount.findFirst({
        where: { ...where, generationId: account.generationId },
        include: { generation: { select: { completedAt: true } } },
      });
      if (current)
        await work(tx, current, current.generation?.completedAt ?? current.createdAt, now());
    });
  let health: Health;
  try {
    health = await driver.health(credentials(account));
  } catch (error) {
    if (error instanceof WhatsappError && !error.retryable) {
      const reason = lostAccess(error.code);
      await apply((tx, current, since, at) =>
        save(tx, current, { status: "action_needed", reason }, {}, since, at),
      );
      return;
    }
    if (finalAttempt)
      await apply(async (tx, current, since, at) => {
        const { status, statusReason } = current;
        if (status === "disconnected") return;
        const healthDueAt = nextCheck({ status, reason: statusReason }, since, at);
        await tx.whatsappAccount.update({ where: { id }, data: { healthDueAt } });
      });
    throw new Error("WhatsApp health check failed", { cause: error });
  }
  await apply(async (tx, current, since, at) => {
    // Meta can leave billing out of an answer. That is no reason to doubt earlier proof.
    const billing =
      health.billing === "unknown" && current.billingStatus === "confirmed"
        ? "confirmed"
        : health.billing;
    await saveTemplates(tx, schoolId, health.templates, at);
    await save(
      tx,
      current,
      assess(current, { ...health, billing }),
      { quality: health.quality, billing },
      since,
      at,
    );
  });
}
