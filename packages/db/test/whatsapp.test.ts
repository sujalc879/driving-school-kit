import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Prisma } from "../src/generated/prisma/client.js";
import {
  disconnectDatabase,
  findSchoolForWhatsapp,
  isClientRequestConflict,
  type Tx,
  withSchool,
} from "../src/index.js";
import { makeSignup, makeStudent, makeWhatsapp, resetTestDb } from "./helpers.js";

const at = new Date("2027-01-04T03:00:00Z");
const hash = "a".repeat(64);
let number = 0;

async function school() {
  const id = randomUUID();
  await withSchool(id, async (tx) => {
    await tx.school.create({ data: { id, name: "Test school", receiptPrefix: "TEST" } });
    await tx.user.create({
      data: {
        schoolId: id,
        role: "owner",
        name: "Owner",
        email: `${id}@example.test`,
        passwordHash: randomUUID(),
      },
    });
  });
  return id;
}
const student = (tx: Tx, schoolId: string) =>
  makeStudent(tx, schoolId, `+9199999${String(++number).padStart(5, "0")}`);

type NewMessage = Prisma.MessageUncheckedCreateInput;
function delivery(schoolId: string, studentId: string, generationId: string | null) {
  return {
    schoolId,
    studentId,
    generationId,
    direction: "out",
    kind: "template",
    status: "queued",
    templateName: "lesson_completed",
    templateVersion: 1,
    params: {},
    relatedType: "m7_tick",
    relatedId: randomUUID(),
    recipientDigest: hash,
    attemptNo: 1,
    sendAfter: at,
    idempotencyKey: randomUUID(),
  } satisfies NewMessage;
}

let a: string;
let b: string;
beforeAll(async () => {
  await resetTestDb();
  a = await school();
  b = await school();
});
afterAll(async () => {
  try {
    await resetTestDb();
  } finally {
    await disconnectDatabase();
  }
});

it("finds a school only by the exact phone ID of its verified, active account", async () => {
  const first = await withSchool(a, (tx) => makeWhatsapp(tx, a, at));
  const second = await withSchool(b, (tx) => makeWhatsapp(tx, b, at, { status: "action_needed" }));
  expect(await findSchoolForWhatsapp(first.phoneNumberId ?? "")).toBe(a);
  expect(await findSchoolForWhatsapp(second.phoneNumberId ?? "")).toBe(b);
  for (const unknown of ["", "phone-%", `phone-${randomUUID()}`, ` ${first.phoneNumberId}`])
    expect(await findSchoolForWhatsapp(unknown), unknown).toBeNull();

  const set = (data: Prisma.WhatsappAccountUncheckedUpdateInput) =>
    withSchool(a, (tx) => tx.whatsappAccount.update({ where: { id: first.id }, data }));
  await set({ status: "disconnected" });
  expect(await findSchoolForWhatsapp(first.phoneNumberId ?? "")).toBeNull();
  // An ID that was saved but never verified by a signup does not route callbacks.
  await set({ generationId: null, testPassedAt: null });
  expect(await findSchoolForWhatsapp(first.phoneNumberId ?? "")).toBeNull();
  await set({ generationId: first.generationId, testPassedAt: at, status: "connected" });
  expect(await findSchoolForWhatsapp(first.phoneNumberId ?? "")).toBe(a);
  // One number can never belong to two schools.
  await expect(
    withSchool(b, (tx) =>
      tx.whatsappAccount.update({
        where: { id: second.id },
        data: { phoneNumberId: first.phoneNumberId },
      }),
    ),
  ).rejects.toMatchObject({ code: "P2002" });
});

it("keeps an account bound to one verified assignment and activates it only with proof", async () => {
  const schoolId = await school();
  const { id } = await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, at));
  const update = (data: Prisma.WhatsappAccountUncheckedUpdateInput) =>
    withSchool(schoolId, (tx) => tx.whatsappAccount.update({ where: { id }, data }));
  for (const [data, constraint] of [
    [{ testPassedAt: null }, "connected"],
    [{ billingStatus: "unknown" }, "connected"],
    [{ billingStatus: "missing" }, "connected"],
    [{ connectedAt: null }, "connected"],
    [{ businessTokenEnc: null }, "assignment"],
    [{ status: "connecting", generationId: null }, "assignment"],
    [{ billingStatus: "paid" }, "billing"],
    // A simulation cannot take a live identifier, and a live account cannot take a synthetic one.
    [{ phoneNumberId: "106540352242922" }, "driver"],
    [{ driver: "meta" }, "driver"],
    [{ driver: "other" }, "driver"],
  ] as const)
    await expect(update(data), JSON.stringify(data)).rejects.toThrow(
      new RegExp(`whatsapp_accounts_${constraint}_check`),
    );
  await expect(
    update({ driver: "meta", wabaId: "102290129340398", phoneNumberId: "106540352242922" }),
  ).resolves.toMatchObject({ driver: "meta" });
  await expect(
    update({ status: "connecting", billingStatus: "unknown", testPassedAt: null }),
  ).resolves.toMatchObject({ status: "connecting" });
});

it("erases signup, challenge and callback secrets with the stage that needed them", async () => {
  const schoolId = await school();
  const open = { completedAt: null, inputEnc: "v1.secret" };
  const attempt = (data: Partial<Prisma.WhatsappAttemptUncheckedCreateInput>) =>
    withSchool(schoolId, (tx) => makeSignup(tx, schoolId, at, data));
  const account = await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, at));
  const generationId = account.generationId ?? "";
  for (const [data, constraint] of [
    [{ inputEnc: "v1.secret" }, "secret"],
    [{ ...open, stage: "failed", errorCode: "invalid_code" }, "secret"],
    [{ ...open, stage: "expired" }, "secret"],
    [{ ...open, stage: "submitted", inputEnc: null }, "secret"],
    [{ ...open, stage: "submitted", inputEnc: "plain code" }, "secret"],
    [{ stateHash: "plain state" }, "secret"],
    [{ ...open, stage: "failed", inputEnc: null }, "outcome"],
    [{ completedAt: null }, "outcome"],
    [{ ...open, stage: "matched" }, "stage"],
    [{ ...open, stage: "pending", kind: "test" }, "stage"],
    [{ ...open, stage: "pending", generationId }, "stage"],
    [{ ...open, stage: "submitted", claimId: randomUUID() }, "claim"],
    [{ ...open, stage: "pending", claimId: randomUUID(), claimedAt: at }, "claim"],
  ] as const)
    await expect(attempt(data), JSON.stringify(data)).rejects.toThrow(
      new RegExp(`whatsapp_attempts_${constraint}_check`),
    );
  await attempt({ ...open, stage: "submitted", claimId: randomUUID(), claimedAt: at });
  await attempt({ ...open, stage: "matched", kind: "test", generationId });

  const event = { schoolId, generationId, accountId: account.id, kind: "message" };
  const callback = (data: Partial<Prisma.WhatsappCallbackUncheckedCreateInput>) =>
    withSchool(schoolId, (tx) =>
      tx.whatsappCallback.create({
        data: { ...event, eventKey: randomUUID(), payloadEnc: "v1.secret", ...data },
      }),
    );
  for (const data of [
    { payloadEnc: null },
    { payloadEnc: '{"from":"plain"}' },
    { status: "processed", processedAt: at },
    { status: "processed", payloadEnc: null },
    { status: "failed" },
    { status: "failed", errorCode: "identity_conflict", payloadEnc: null },
  ])
    await expect(callback(data), JSON.stringify(data)).rejects.toThrow(
      /whatsapp_callbacks_state_check/,
    );
  await expect(callback({ kind: "history" })).rejects.toThrow(/whatsapp_callbacks_kind_check/);
  await callback({ status: "failed", errorCode: "identity_conflict" });
  const { eventKey } = await callback({ status: "processed", payloadEnc: null, processedAt: at });
  await expect(callback({ eventKey })).rejects.toMatchObject({ code: "P2002" });
});

it("accepts only complete student deliveries, one successor per attempt and tight owner tests", async () => {
  const schoolId = await school();
  const { base, generationId } = await withSchool(schoolId, async (tx) => {
    const { generationId } = await makeWhatsapp(tx, schoolId, at);
    if (!generationId) throw Error();
    const { id } = await student(tx, schoolId);
    return { generationId, base: delivery(schoolId, id, generationId) };
  });
  const create = (data: Partial<NewMessage>) =>
    withSchool(schoolId, (tx) =>
      tx.message.create({ data: { ...base, idempotencyKey: randomUUID(), ...data } }),
    );
  for (const data of [
    { recipientDigest: null },
    { templateVersion: null },
    { attemptNo: null },
    { attemptNo: 2 },
    { sendAfter: null },
    { generationId: null },
    { studentId: null },
    { direction: "in" },
    { templateName: "payment_receipt" },
    { relatedType: "m7_payment" },
    { retryOfId: randomUUID() },
    { clientRequestId: randomUUID() },
  ] as const)
    await expect(create(data), JSON.stringify(data)).rejects.toThrow(
      /messages_student_delivery_check/,
    );
  // A school that never connected keeps the skipped record without a sender.
  await create({ generationId: null, status: "skipped", skipReason: "whatsapp_not_connected" });
  // Rows from before delivery existed remain valid without any of the new columns.
  await withSchool(schoolId, (tx) =>
    tx.message.create({
      data: {
        schoolId,
        studentId: base.studentId,
        direction: "out",
        kind: "template",
        status: "queued",
        relatedType: "m5_payment",
        idempotencyKey: randomUUID(),
      },
    }),
  );

  const claim = { claimId: randomUUID(), claimedAt: at };
  for (const data of [{ claimId: randomUUID() }, { claimedAt: at }, { ...claim, status: "sent" }])
    await expect(create(data as Partial<NewMessage>)).rejects.toThrow(/messages_claim_check/);
  for (const data of [
    { uncertainAt: at },
    { uncertainAt: at, dispatchStartedAt: at, status: "failed" },
    { ...claim, uncertainAt: at, dispatchStartedAt: at },
  ])
    await expect(create(data as Partial<NewMessage>)).rejects.toThrow(/messages_uncertain_check/);
  await create({ uncertainAt: at, dispatchStartedAt: at });

  const first = await create({ status: "failed" });
  const clientRequestId = randomUUID();
  const next = { attemptNo: 2, retryOfId: first.id };
  await create({ ...next, clientRequestId });
  const twice = await create({ ...next, clientRequestId: randomUUID() }).catch((error) => error);
  expect(twice).toMatchObject({ code: "P2002" });
  expect(isClientRequestConflict(twice)).toBe(false);
  const other = await create({ status: "failed" });
  const replay = await create({ attemptNo: 2, retryOfId: other.id, clientRequestId }).catch(
    (error) => error,
  );
  expect(isClientRequestConflict(replay)).toBe(true);

  const reply = {
    studentId: null,
    kind: "text",
    templateName: null,
    params: undefined,
    relatedType: "m7_owner_test",
    body: "Test",
    generationId,
  } as const;
  await create(reply);
  for (const data of [
    { ...reply, studentId: base.studentId },
    { ...reply, body: null },
    { ...reply, generationId: null },
    { ...reply, params: { to: "someone" } },
  ])
    await expect(create(data)).rejects.toThrow(/messages_owner_test_check/);
});

it("links one WhatsApp identity to one current student and removes a deleted student's attempts", async () => {
  const schoolId = await school();
  const identity = { wabaId: "waba-1", userId: "IN.100" };
  const ids = await withSchool(schoolId, async (tx) => {
    const { generationId } = await makeWhatsapp(tx, schoolId, at);
    const first = await student(tx, schoolId);
    const second = await student(tx, schoolId);
    await tx.student.update({
      where: { id: first.id },
      data: { waUserId: identity.userId, waWabaId: identity.wabaId },
    });
    const base = delivery(schoolId, first.id, generationId);
    const original = await tx.message.create({ data: { ...base, status: "failed" } });
    await tx.message.create({
      data: {
        ...base,
        idempotencyKey: randomUUID(),
        attemptNo: 2,
        retryOfId: original.id,
        clientRequestId: randomUUID(),
      },
    });
    return { first: first.id, second: second.id };
  });
  const link = (waWabaId: string | null, waUserId: string | null) =>
    withSchool(schoolId, (tx) =>
      tx.student.update({ where: { id: ids.second }, data: { waUserId, waWabaId } }),
    );
  await expect(link(identity.wabaId, identity.userId)).rejects.toMatchObject({ code: "P2002" });
  await expect(link(identity.wabaId, null)).rejects.toThrow(/students_wa_identity_check/);
  // The same ID issued by a different business is a different person.
  await link("waba-2", identity.userId);
  await withSchool(schoolId, async (tx) => {
    expect(await tx.message.count()).toBe(2);
    await tx.student.delete({ where: { id: ids.first } });
    expect(await tx.message.count()).toBe(0);
  });
  await link(identity.wabaId, identity.userId);
});

it("refuses an attempt, account or earlier message from another school", async () => {
  const foreign = await withSchool(b, async (tx) => {
    const account = await tx.whatsappAccount.findFirstOrThrow();
    const { id } = await student(tx, b);
    const message = await tx.message.create({
      data: { ...delivery(b, id, account.generationId), status: "failed" },
    });
    return { accountId: account.id, generationId: account.generationId ?? "", id: message.id };
  });
  const local = await withSchool(a, async (tx) => {
    const { id, generationId } = await tx.whatsappAccount.findFirstOrThrow();
    const { id: studentId } = await student(tx, a);
    return { accountId: id, generationId: generationId ?? "", studentId };
  });
  const base = delivery(a, local.studentId, local.generationId);
  const event = { schoolId: a, eventKey: randomUUID(), kind: "status", payloadEnc: "v1.secret" };
  const { accountId, generationId } = local;
  const writes: ((tx: Tx) => Promise<unknown>)[] = [
    (tx) => tx.message.create({ data: { ...base, generationId: foreign.generationId } }),
    (tx) =>
      tx.message.create({
        data: { ...base, attemptNo: 2, retryOfId: foreign.id, clientRequestId: randomUUID() },
      }),
    (tx) =>
      tx.whatsappCallback.create({
        data: { ...event, generationId, accountId: foreign.accountId },
      }),
    (tx) =>
      tx.whatsappCallback.create({
        data: { ...event, accountId, generationId: foreign.generationId },
      }),
    (tx) =>
      tx.whatsappAccount.update({
        where: { id: accountId },
        data: { generationId: foreign.generationId },
      }),
  ];
  for (const write of writes)
    await expect(withSchool(a, write)).rejects.toMatchObject({ code: "P2003" });
});
