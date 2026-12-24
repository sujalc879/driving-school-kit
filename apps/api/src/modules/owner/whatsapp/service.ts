import { randomBytes, randomUUID } from "node:crypto";
import type { Tx, WhatsappAttempt } from "@ds/db";
import {
  openWhatsapp,
  sealWhatsapp,
  type WhatsappServer,
  whatsappDigest,
} from "@ds/integrations/whatsapp";
import { challengeText } from "@ds/shared";
import {
  type Accepted,
  type Challenge,
  type Connect,
  fakeSignup,
  type RequestId,
  type SessionIdentity,
  type SignupAttempt,
} from "@ds/shared/contract";
import { enqueueWhatsapp } from "../../../plugins/after-commit.js";
import { AppError } from "../../../plugins/errors.js";
import { equal } from "../../auth/crypto.js";
import { type Actor, actor, audit, invalid, missing } from "../common.js";

// Meta's popup can include creating a business and verifying a phone.
const signupMinutes = 30;
const testMinutes = 10;
const minutesAfter = (at: Date, minutes: number) => new Date(+at + minutes * 60_000);

export function expired(): never {
  throw new AppError(409, "WHATSAPP_SIGNUP_EXPIRED", "This request has ended. Start again.");
}
function conflict(message: string): never {
  throw new AppError(409, "REQUEST_CONFLICT", message);
}

/** Return the attempt that a repeated request already created, if this owner may see it. */
async function earlier(
  tx: Tx,
  kind: "signup" | "test",
  { clientRequestId }: RequestId,
  who: Actor,
) {
  const row = await tx.whatsappAttempt.findFirst({ where: { clientRequestId } });
  if (!row) return null;
  if (row.kind !== kind || row.ownerId !== who.actorId)
    conflict("This request was already used for something else.");
  // Only an unused attempt still has its one-time value.
  if (row.stage !== "pending" || !row.inputEnc || row.expiresAt <= who.at) expired();
  return { row, value: openWhatsapp(row.inputEnc, who.schoolId, kind, row.id) };
}

function signupResult(
  row: Pick<WhatsappAttempt, "id" | "expiresAt">,
  state: string,
  { signup }: WhatsappServer,
): SignupAttempt {
  return { attemptId: row.id, state, expiresAt: row.expiresAt.toISOString(), ...signup };
}

export async function replaySignup(
  tx: Tx,
  input: RequestId,
  session: SessionIdentity,
  whatsapp: WhatsappServer,
) {
  const prior = await earlier(tx, "signup", input, actor(session));
  if (!prior) return null;
  if (prior.row.sessionId !== session.sessionId) expired();
  return signupResult(prior.row, prior.value, whatsapp);
}

/** Start one Embedded Signup for this owner and web session. An unused earlier one ends. */
export async function startSignup(
  tx: Tx,
  input: RequestId,
  session: SessionIdentity,
  whatsapp: WhatsappServer,
) {
  const replay = await replaySignup(tx, input, session, whatsapp);
  if (replay) return { created: false, result: replay };
  const { schoolId, actorId, at } = actor(session);
  await tx.whatsappAttempt.updateMany({
    where: { kind: "signup", stage: "pending" },
    data: { stage: "superseded", inputEnc: null },
  });
  const id = randomUUID();
  const state = randomBytes(32).toString("base64url");
  const row = await tx.whatsappAttempt.create({
    data: {
      id,
      schoolId,
      ownerId: actorId,
      sessionId: session.sessionId,
      clientRequestId: input.clientRequestId,
      kind: "signup",
      stateHash: whatsappDigest(state, schoolId, "state"),
      inputEnc: sealWhatsapp(state, schoolId, "signup", id),
      createdAt: at,
      expiresAt: minutesAfter(at, signupMinutes),
    },
  });
  return { created: true, result: signupResult(row, state, whatsapp) };
}

/** Meta's identifiers are numbers. A simulation may use only the ones derived from its attempt. */
function checkIdentifiers(input: Connect, driver: WhatsappServer["driver"]) {
  const { code, wabaId, phoneNumberId } = input;
  const fake = fakeSignup(input.attemptId.toLowerCase(), input.mode);
  const valid =
    driver === "meta"
      ? /^\d+$/.test(wabaId) && /^\d+$/.test(phoneNumberId)
      : code === fake.code && wabaId === fake.wabaId && phoneNumberId === fake.phoneNumberId;
  if (!valid) invalid("These WhatsApp details do not match this sign-up.");
}

/** Accept the browser's result once. A job exchanges the code after commit. */
export async function connectWhatsapp(
  tx: Tx,
  input: Connect,
  session: SessionIdentity,
  whatsapp: WhatsappServer,
): Promise<{ created: boolean; result: Accepted }> {
  const who = actor(session);
  const { schoolId, at } = who;
  const { attemptId, state, ...details } = input;
  const attempt =
    (await tx.whatsappAttempt.findFirst({ where: { id: attemptId, kind: "signup" } })) ?? missing();
  const { id } = attempt;
  if (
    attempt.ownerId !== session.userId ||
    attempt.sessionId !== session.sessionId ||
    !equal(attempt.stateHash, whatsappDigest(state, schoolId, "state"))
  )
    expired();
  checkIdentifiers(input, whatsapp.driver);
  const pin = details.mode === "new" ? details.pin : null;
  const inputDigest = whatsappDigest(
    JSON.stringify([details.mode, details.code, details.wabaId, details.phoneNumberId, pin]),
    schoolId,
    "connect",
  );
  if (attempt.inputDigest) {
    if (!equal(attempt.inputDigest, inputDigest))
      conflict("This sign-up was already completed with different details.");
    return { created: false, result: { id } };
  }
  if (attempt.stage !== "pending" || attempt.expiresAt <= at) expired();
  // The latest completed sign-up wins. An older one that is still running stops.
  await tx.whatsappAttempt.updateMany({
    where: {
      kind: "signup",
      id: { not: id },
      stage: { in: ["submitted", "exchanged", "bound", "subscribed", "registered"] },
    },
    data: { stage: "superseded", inputEnc: null, claimId: null, claimedAt: null },
  });
  await tx.whatsappAttempt.update({
    where: { id },
    data: {
      stage: "submitted",
      inputDigest,
      inputEnc: sealWhatsapp(JSON.stringify(details), schoolId, "signup", id),
    },
  });
  await audit(tx, who, "whatsapp_attempt", id, "connect", undefined, { mode: details.mode });
  enqueueWhatsapp(tx, { schoolId, attemptId: id });
  return { created: true, result: { id } };
}

// Leave out characters that are easy to confuse.
const letters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
function newPhrase() {
  const code = Array.from(randomBytes(8), (byte) => letters[byte % letters.length]).join("");
  return `TEST ${code.slice(0, 4)}-${code.slice(4)}`;
}

export async function replayTest(tx: Tx, input: RequestId, who: Actor): Promise<Challenge | null> {
  const prior = await earlier(tx, "test", input, who);
  if (!prior) return null;
  const { id, expiresAt } = prior.row;
  return { id, phrase: prior.value, expiresAt: expiresAt.toISOString() };
}

/** Give the owner a phrase to send to the school's number from another WhatsApp account. */
export async function requestOwnerTest(
  tx: Tx,
  input: RequestId,
  session: SessionIdentity,
  { driver }: WhatsappServer,
): Promise<{ created: boolean; result: Challenge }> {
  const who = actor(session);
  const { schoolId, actorId, at } = who;
  const replay = await replayTest(tx, input, who);
  if (replay) return { created: false, result: replay };
  const account = await tx.whatsappAccount.findFirst({
    where: { driver, status: { not: "disconnected" } },
    select: { generationId: true },
  });
  if (!account?.generationId) conflict("Connect WhatsApp before you test it.");
  await tx.whatsappAttempt.updateMany({
    where: { kind: "test", stage: "pending" },
    data: { stage: "superseded", inputEnc: null },
  });
  const id = randomUUID();
  const phrase = newPhrase();
  const expiresAt = minutesAfter(at, testMinutes);
  await tx.whatsappAttempt.create({
    data: {
      id,
      schoolId,
      ownerId: actorId,
      sessionId: session.sessionId,
      clientRequestId: input.clientRequestId,
      kind: "test",
      generationId: account.generationId,
      stateHash: whatsappDigest(challengeText(phrase) ?? "", schoolId, "challenge"),
      inputEnc: sealWhatsapp(phrase, schoolId, "test", id),
      createdAt: at,
      expiresAt,
    },
  });
  return { created: true, result: { id, phrase, expiresAt: expiresAt.toISOString() } };
}
