import { type Prisma, type Tx, withSchool } from "@ds/db";
import {
  deadPhone,
  type PushDriver,
  PushError,
  type PushMessage,
  type PushOutcome,
} from "@ds/integrations/push";
import { type PushJob, pushKindSchema } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { UnrecoverableError } from "bullmq";
import { log } from "../log.js";
import { pushContent, pushFields } from "./content.js";

/** Events that no worker holds. A claim older than two minutes belongs to a stopped one. */
export const claimable = (at: Date) =>
  ({
    OR: [
      { status: "pending" },
      { status: "processing", claimedAt: { lte: new Date(+at - 120_000) } },
    ],
  }) satisfies Prisma.PushEventWhereInput;

/** Expo refused this push for good. Another try can't help, so it goes to the failed jobs. */
export class PushRefused extends UnrecoverableError {
  constructor(readonly code: string) {
    super("Push was refused");
  }
}

/** The phones on which this person is still signed in. */
async function phones(tx: Tx, userId: string, at: Date) {
  const rows = await tx.deviceToken.findMany({
    where: { userId, session: { revokedAt: null, expiresAt: { gt: at } } },
    orderBy: [{ lastSeenAt: "desc" }, { id: "asc" }],
    take: 20,
    select: { id: true, expoPushToken: true },
  });
  return rows.map(({ id, expoPushToken }) => ({ id, token: expoPushToken }));
}

/** Claim the event, check the recipient again and collect everything the driver needs. */
async function begin({ schoolId, eventId: id }: PushJob, at: Date) {
  type Begun = { kind: string; message?: PushMessage };
  return withSchool(schoolId, async (tx): Promise<Begun | undefined> => {
    const claim = await tx.pushEvent.updateMany({
      where: { id, ...claimable(at) },
      data: { status: "processing", claimedAt: at },
    });
    if (!claim.count) return;
    const event = await tx.pushEvent.findUniqueOrThrow({ where: { id }, select: pushFields });
    const content = await pushContent(tx, event, at);
    const devices = "skip" in content ? [] : await phones(tx, event.recipientId, at);
    if ("skip" in content || !devices.length) {
      const reason = "skip" in content ? content.skip : "no_device";
      await tx.pushEvent.update({
        where: { id },
        data: { status: "skipped", claimedAt: null, reason },
      });
      return { kind: event.kind };
    }
    const kind = pushKindSchema.parse(event.kind);
    return { kind, message: { eventId: id, kind, ...content, devices } };
  });
}

/** Forget phones that Expo calls dead. A phone that registered again since then stays. */
export function forgetPhones(tx: Tx, ids: string[], sentAt: Date) {
  return tx.deviceToken.deleteMany({ where: { id: { in: ids }, lastSeenAt: { lte: sentAt } } });
}

/** Decide what one answer means for the event as a whole. */
function settle(outcomes: PushOutcome[]) {
  const tickets = outcomes.flatMap((o) =>
    "ticket" in o ? [{ deviceId: o.deviceId, ticket: o.ticket }] : [],
  );
  if (tickets.length) return { status: "recorded", recordedAt: now(), tickets };
  const refused = outcomes.find((o) => "error" in o && o.error !== deadPhone);
  return refused && "error" in refused
    ? { status: "failed", reason: refused.error }
    : { status: "skipped", reason: "no_device" };
}

/**
 * Send one push after its change was committed. If a worker stops after Expo accepted it,
 * the next one sends it again under the same tag, and the phone shows it once.
 */
export async function deliverPush(job: PushJob, driver: PushDriver, finalAttempt: boolean) {
  const { schoolId, eventId: id } = job;
  const at = now();
  const begun = await begin(job, at);
  // We help the school to get its connection back, whether or not the owner has a phone.
  if (begun?.kind === "whatsapp_action_needed") log.error(begun.kind, { schoolId });
  const message = begun?.message;
  if (!message) return;
  /** Save the outcome only while this worker still holds the event. */
  const finish = (
    data: Prisma.PushEventUncheckedUpdateManyInput,
    also: (tx: Tx) => Promise<unknown> = async () => {},
  ) =>
    withSchool(schoolId, async (tx) => {
      await also(tx);
      await tx.pushEvent.updateMany({
        where: { id, status: "processing", claimedAt: at },
        data: { ...data, claimedAt: null },
      });
    });
  let outcomes: PushOutcome[];
  try {
    outcomes = await driver.send(message);
  } catch (error) {
    const known = error instanceof PushError ? error : new PushError("push_failed", true);
    const final = finalAttempt || !known.retryable;
    await finish(final ? { status: "failed", reason: known.code } : { status: "pending" });
    if (!known.retryable) throw new PushRefused(known.code);
    throw new Error("Push was not accepted", { cause: error });
  }
  const dead = outcomes.flatMap((o) => ("error" in o && o.error === deadPhone ? [o.deviceId] : []));
  const result = settle(outcomes);
  await finish(result, (tx) => forgetPhones(tx, dead, at));
  if (result.status === "failed") throw new PushRefused(result.reason ?? "expo_error");
}
