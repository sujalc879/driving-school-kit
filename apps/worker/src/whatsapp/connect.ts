import { randomUUID } from "node:crypto";
import { mapDatabaseError, type Tx, type WhatsappAttempt, withSchool } from "@ds/db";
import {
  openWhatsapp,
  sealWhatsapp,
  type WhatsappDriver,
  WhatsappError,
} from "@ds/integrations/whatsapp";
import type { Template, WaConnectJob, WaJob } from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { z } from "zod";
import { credentials } from "./account.js";
import { alertOwner, lockSchool, recordChange, staleBefore } from "./records.js";

const stages = ["submitted", "exchanged", "bound", "subscribed", "registered"] as const;
export type SignupStage = (typeof stages)[number];
export const signupStages: string[] = [...stages];

// What the browser returned. Each stage drops the parts that later stages don't need.
const inputSchema = z.strictObject({
  mode: z.enum(["coexistence", "new"]),
  wabaId: z.string(),
  phoneNumberId: z.string(),
  code: z.string().optional(),
  token: z.string().optional(),
  pin: z.string().optional(),
});
type Input = z.infer<typeof inputSchema>;
type Claimed = WhatsappAttempt & { claimId: string; claimedAt: Date };

/** A newer sign-up took over, or another worker holds this one. Stop without a trace. */
class Superseded extends Error {}
/** This sign-up can't succeed. The owner has to act and start again. */
class SignupRefused extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

function claim({ schoolId, attemptId: id }: WaConnectJob, at: Date) {
  return withSchool(schoolId, async (tx) => {
    const [row] = await tx.whatsappAttempt.updateManyAndReturn({
      where: {
        id,
        kind: "signup",
        stage: { in: signupStages },
        OR: [{ claimedAt: null }, { claimedAt: { lt: staleBefore(at) } }],
      },
      data: { claimId: randomUUID(), claimedAt: at },
    });
    return row as Claimed | undefined;
  });
}

function readInput({ schoolId, id, inputEnc }: WhatsappAttempt): Input {
  return inputSchema.parse(JSON.parse(openWhatsapp(inputEnc ?? "", schoolId, "signup", id)));
}

/** Save a finished stage under this worker's claim, and renew the claim. */
async function advance(tx: Tx, row: Claimed, stage: SignupStage, input: Input): Promise<Claimed> {
  const { id, schoolId, claimId } = row;
  const [next] = await tx.whatsappAttempt.updateManyAndReturn({
    where: { id, claimId, stage: row.stage },
    data: {
      stage,
      claimedAt: now(),
      inputEnc: sealWhatsapp(JSON.stringify(input), schoolId, "signup", id),
    },
  });
  if (!next) throw new Superseded();
  return next as Claimed;
}

/**
 * Make the verified number this school's sender. Until here nothing about the current
 * connection has changed. The same number keeps its generation, so its test proof and
 * later delivery reports stay valid.
 */
async function bind(
  row: Claimed,
  input: Input,
  driver: WhatsappDriver,
  verified: Awaited<ReturnType<WhatsappDriver["verify"]>>,
) {
  const { schoolId } = row;
  const { mode, wabaId, phoneNumberId, token = "", pin } = input;
  const { displayName, displayPhone, coexistence } = verified;
  return withSchool(schoolId, async (tx) => {
    await lockSchool(tx);
    const next = await advance(tx, row, "bound", { mode, wabaId, phoneNumberId, pin });
    const at = now();
    const before = await tx.whatsappAccount.findFirst();
    const same =
      before?.generationId &&
      before.driver === driver.name &&
      before.wabaId === wabaId &&
      before.phoneNumberId === phoneNumberId
        ? before
        : null;
    const generationId = same?.generationId ?? row.id;
    const status = same?.status === "connected" ? "connected" : "connecting";
    const data = {
      generationId,
      driver: driver.name,
      wabaId,
      phoneNumberId,
      displayName,
      displayPhone,
      isCoexistence: coexistence,
      businessTokenEnc: sealWhatsapp(token, schoolId, "token", generationId),
      status,
      statusReason: null,
      healthDueAt: null,
      ...(same
        ? {}
        : {
            billingStatus: "unknown",
            testPassedAt: null,
            connectedAt: null,
            lastCheckedAt: null,
            qualityRating: null,
          }),
    } as const;
    if (!same) {
      await tx.whatsappTemplate.deleteMany();
      // A phrase or reply for the previous number proves nothing about this one.
      await tx.whatsappAttempt.updateMany({
        where: { kind: "test", stage: { in: ["pending", "matched", "sent"] } },
        data: { stage: "superseded", inputEnc: null },
      });
    }
    const account = before
      ? await tx.whatsappAccount.update({ where: { id: before.id }, data })
      : await tx.whatsappAccount.create({ data: { schoolId, createdAt: at, ...data } });
    await recordChange(tx, {
      schoolId,
      entity: "whatsapp_account",
      entityId: account.id,
      action: before ? "update" : "create",
      before: before ? { status: before.status } : undefined,
      after: { status, newNumber: !same, coexistence },
      at,
    });
    return next;
  });
}

/** The account this sign-up set up, if a newer one hasn't replaced it. */
async function boundAccount(tx: Tx, { wabaId, phoneNumberId }: Input) {
  const account = await tx.whatsappAccount.findFirst({ where: { wabaId, phoneNumberId } });
  if (!account) throw new Superseded();
  return account;
}

export async function saveTemplates(tx: Tx, schoolId: string, templates: Template[], at: Date) {
  for (const { name, language, version, status, reason } of templates) {
    const data = { version, status, rejectReason: reason, updatedAt: at };
    await tx.whatsappTemplate.upsert({
      where: { schoolId_name_language: { schoolId, name, language } },
      create: { schoolId, name, language, createdAt: at, ...data },
      update: data,
    });
  }
}

// Provider errors carry a numeric code that means little to an owner. Name the step instead.
const refusals: Record<SignupStage, string> = {
  submitted: "code_expired",
  exchanged: "verification_failed",
  bound: "subscription_failed",
  subscribed: "registration_failed",
  registered: "templates_failed",
};
const explained = ["invalid_grant", "phone_mismatch", "number_unverified", "invalid_phone"];

/** Run the next stage. Calls to Meta happen between transactions, never inside one. */
async function step(row: Claimed, driver: WhatsappDriver): Promise<Claimed | WaJob[]> {
  const { schoolId } = row;
  const within = <T>(work: (tx: Tx) => Promise<T>) => withSchool(schoolId, work);
  const input = readInput(row);
  const { mode, wabaId, phoneNumberId } = input;
  if (row.stage === "submitted") {
    // The code works once. If this process stops before the token is saved, the owner
    // has to connect again.
    const token = await driver.exchange(input.code ?? "");
    return within((tx) => advance(tx, row, "exchanged", { ...input, code: undefined, token }));
  }
  if (row.stage === "exchanged") {
    const verified = await driver.verify({ token: input.token ?? "", wabaId, phoneNumberId });
    if (verified.coexistence !== (mode === "coexistence")) throw new SignupRefused("mode_mismatch");
    try {
      return await bind(row, input, driver, verified);
    } catch (error) {
      if (mapDatabaseError(error)?.code === "ALREADY_EXISTS")
        throw new SignupRefused("number_in_use");
      throw error;
    }
  }
  const account = await within((tx) => boundAccount(tx, input));
  const access = credentials(account);
  if (row.stage === "bound") {
    await driver.subscribe(access);
    return within((tx) => advance(tx, row, "subscribed", input));
  }
  if (row.stage === "subscribed") {
    // The WhatsApp Business app already registered a coexistence number (RESEARCH_NOTES §1.5).
    if (mode === "new") await driver.register(access, input.pin ?? "");
    return within((tx) => advance(tx, row, "registered", { mode, wabaId, phoneNumberId }));
  }
  const templates = await driver.ensureTemplates(access);
  return within(async (tx) => {
    await lockSchool(tx);
    const at = now();
    const current = await boundAccount(tx, input);
    const done = await tx.whatsappAttempt.updateMany({
      where: { id: row.id, claimId: row.claimId, stage: "registered" },
      data: {
        stage: "completed",
        completedAt: at,
        inputEnc: null,
        claimId: null,
        claimedAt: null,
      },
    });
    if (!done.count) throw new Superseded();
    await saveTemplates(tx, schoolId, templates, at);
    await tx.whatsappAccount.update({ where: { id: current.id }, data: { healthDueAt: at } });
    return [{ schoolId, accountId: current.id }];
  });
}

/** A sign-up must be able to end even if its details can no longer be opened. */
function savedInput(row: WhatsappAttempt) {
  try {
    return readInput(row);
  } catch {
    return null;
  }
}

/** End a sign-up. A connection that it had already set up needs the owner. */
export async function failSignup(
  { schoolId, id, claimId, stage }: Pick<WhatsappAttempt, "schoolId" | "id" | "claimId" | "stage">,
  reason: string,
  error: string,
) {
  await withSchool(schoolId, async (tx) => {
    await lockSchool(tx);
    const at = now();
    const row = await tx.whatsappAttempt.findFirst({ where: { id, claimId, stage } });
    if (!row) return;
    const input = savedInput(row);
    await tx.whatsappAttempt.update({
      where: { id },
      data: { stage: "failed", errorCode: reason, inputEnc: null, claimId: null, claimedAt: null },
    });
    await recordChange(tx, {
      schoolId,
      entity: "whatsapp_attempt",
      entityId: id,
      action: "fail",
      after: { stage, reason, error },
      at,
    });
    if (!input || !["bound", "subscribed", "registered"].includes(stage)) return;
    const { wabaId, phoneNumberId } = input;
    const account = await tx.whatsappAccount.findFirst({
      where: { wabaId, phoneNumberId, status: "connecting" },
    });
    if (!account) return;
    await tx.whatsappAccount.update({
      where: { id: account.id },
      data: { status: "action_needed", statusReason: reason },
    });
    await alertOwner(tx, {
      schoolId,
      entity: "whatsapp_account",
      entityId: account.id,
      action: "whatsapp_action_needed",
      before: { status: account.status },
      after: { status: "action_needed", reason },
      at,
    });
  });
}

export async function connectSchool(
  job: WaConnectJob,
  driver: WhatsappDriver,
  finalAttempt: boolean,
): Promise<WaJob[]> {
  let row = await claim(job, now());
  if (!row) return [];
  try {
    for (;;) {
      const next = await step(row, driver);
      if (Array.isArray(next)) return next;
      row = next;
    }
  } catch (error) {
    if (error instanceof Superseded) return [];
    const stage = row.stage as SignupStage;
    if (error instanceof SignupRefused) {
      await failSignup(row, error.reason, error.reason);
      return [];
    }
    const provider = error instanceof WhatsappError ? error : null;
    if (provider && !provider.retryable) {
      const { code } = provider;
      await failSignup(row, explained.includes(code) ? code : refusals[stage], code);
      return [];
    }
    if (finalAttempt) {
      const reason = provider ? "provider_unavailable" : "setup_interrupted";
      await failSignup(row, reason, provider?.code ?? reason);
    } else {
      const { id, claimId } = row;
      await withSchool(job.schoolId, (tx) =>
        tx.whatsappAttempt.updateMany({
          where: { id, claimId },
          data: { claimId: null, claimedAt: null },
        }),
      );
    }
    throw new Error("WhatsApp sign-up failed", { cause: error });
  }
}
