import { randomUUID } from "node:crypto";
import { type Prisma, withSchool } from "@ds/db";
import { makeSignup, makeWhatsapp } from "@ds/db/test";
import { whatsappDigest } from "@ds/integrations/whatsapp";
import {
  messagePageSchema,
  receiptStatusesSchema,
  recordedSchema,
  tickResultSchema,
  whatsappStateSchema,
} from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Publish } from "../../../plugins/after-commit.js";
import { classroom } from "../../trainer/fixtures.js";

const start = "2027-01-04T06:00:00+05:30";
const publish = vi.fn<Publish>(async () => {});
const a = classroom({ publish });
const b = classroom({ publish });
beforeAll(async () => {
  for (const { schoolId } of [a, b])
    await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, now()));
});
beforeEach(() => publish.mockClear());
afterEach(() => setTestNow(start));

type School = typeof a;
type Learner = Awaited<ReturnType<School["enroll"]>>;
const within = <T>(school: School, work: Parameters<typeof withSchool<T>>[1]) =>
  withSchool(school.schoolId, work);
const update = (school: School, where: Prisma.MessageWhereInput, data: object) =>
  within(school, (tx) => tx.message.updateMany({ where, data }));
const failed = { status: "failed", errorCode: "meta_131026", dispatchStartedAt: new Date(start) };

/** Tick a lesson and let its message fail at Meta. */
async function failedLesson(school: School, r: Learner, lesson = 0) {
  const response = await r.request("POST", "ticks", r.tick(lesson, true));
  const { tickId } = tickResultSchema.parse(response.json());
  await update(school, { relatedId: tickId, templateName: "lesson_completed" }, failed);
  return within(school, (tx) =>
    tx.message.findFirstOrThrow({
      where: { relatedId: tickId, templateName: "lesson_completed" },
    }),
  );
}
const history = async (school: School, studentId: string, query = "") =>
  messagePageSchema.parse(
    (await school.call("GET", `students/${studentId}/messages${query}`)).json(),
  );
const failures = async (school: School, query = "") =>
  messagePageSchema.parse((await school.call("GET", `whatsapp/failures${query}`)).json());
const resend = (school: School, id: string, clientRequestId: string = randomUUID()) =>
  school.call("POST", `messages/${id}/resend`, { clientRequestId });
const code = (response: { json(): { error: { code: string } } }) => response.json().error.code;

it("shows one student's outgoing messages in stable pages", async () => {
  const r = await a.enroll(3);
  const other = await a.enroll();
  await failedLesson(a, r);
  const { schoolId } = a;
  await within(a, async (tx) => {
    const base = {
      schoolId,
      studentId: r.studentId,
      kind: "template" as const,
      templateName: "lesson_completed",
      createdAt: new Date(+now() - 1000),
    };
    // A record from before delivery existed, and a reply that belongs in the app instead.
    await tx.message.create({
      data: {
        ...base,
        direction: "out",
        status: "queued",
        relatedType: "m4_tick",
        idempotencyKey: randomUUID(),
      },
    });
    await tx.message.create({
      data: { ...base, direction: "in", kind: "text", status: "delivered", body: "Private reply" },
    });
  });
  const all = await history(a, r.studentId);
  expect(all.items.map((m) => [m.template, m.status, m.reason])).toEqual(
    expect.arrayContaining([
      ["admission_welcome", "queued", null],
      ["lesson_completed", "failed", "meta_131026"],
      ["lesson_completed", "historical", null],
    ]),
  );
  expect(all.items).toHaveLength(3);
  expect(all.items.at(-1)?.status).toBe("historical");
  expect(JSON.stringify(all)).not.toMatch(/Private reply|phone-|wamid/);

  const paged = [];
  let cursor: string | null = null;
  do {
    const page = await history(a, r.studentId, `?limit=1${cursor ? `&cursor=${cursor}` : ""}`);
    paged.push(...page.items);
    cursor = page.nextCursor;
    // A new message arrives while the owner is paging. It never repeats or hides a row.
    if (paged.length === 1) {
      setTestNow("2027-01-04T06:05:00+05:30");
      await failedLesson(a, r, 1);
    }
  } while (cursor);
  expect(paged).toEqual(all.items);

  const theirs = (await history(a, other.studentId)).items[0]?.id;
  for (const bad of [theirs, randomUUID()])
    expect((await a.call("GET", `students/${r.studentId}/messages?cursor=${bad}`)).statusCode).toBe(
      404,
    );
  expect((await b.call("GET", `students/${r.studentId}/messages`)).statusCode).toBe(404);
});

it("resends the latest failure once, whatever is tapped or lost", async () => {
  const { schoolId } = a;
  const r = await a.enroll();
  const first = await failedLesson(a, r);
  expect((await history(a, r.studentId)).items.find((m) => m.id === first.id)).toMatchObject({
    canResend: true,
  });
  publish.mockClear();
  const clientRequestId = randomUUID();
  const taps = await Promise.all([
    resend(a, first.id, clientRequestId),
    resend(a, first.id, clientRequestId),
    resend(a, first.id),
  ]);
  const statuses = taps.map((response) => response.statusCode).sort();
  // One of the two request IDs wins. The other sees that a newer attempt exists.
  expect([
    [200, 202, 409],
    [202, 409, 409],
  ]).toContainEqual(statuses);
  const [next, ...others] = await within(a, (tx) =>
    tx.message.findMany({ where: { retryOfId: first.id } }),
  );
  expect(others).toEqual([]);
  if (!next) throw Error();
  expect(publish.mock.calls).toEqual([[{ schoolId, messageId: next.id }]]);
  // The owner's app lost the answer and asks again with the same request ID.
  const repeated = await resend(a, first.id, next.clientRequestId ?? "");
  expect([repeated.statusCode, repeated.json()]).toEqual([200, { id: next.id }]);
  expect(publish).toHaveBeenCalledOnce();

  expect(next).toMatchObject({
    attemptNo: 2,
    status: "queued",
    params: first.params,
    relatedId: first.relatedId,
    idempotencyKey: `${first.idempotencyKey}:2`,
    dispatchStartedAt: null,
  });
  expect(await within(a, (tx) => tx.message.findUnique({ where: { id: first.id } }))).toEqual(
    first,
  );
  expect(
    await within(a, (tx) => tx.auditLog.findMany({ where: { entityId: next.id } })),
  ).toMatchObject([{ entity: "message", action: "resend", after: { attempt: 2 } }]);
  // The same request ID can't be used for a different message.
  const second = await failedLesson(a, r, 1);
  expect(code(await resend(a, second.id, next.clientRequestId ?? ""))).toBe("REQUEST_CONFLICT");

  // A failed resend can be sent again, with its own number.
  await update(a, { id: next.id }, failed);
  expect(code(await resend(a, first.id))).toBe("MESSAGE_NOT_RESENDABLE");
  const third = await resend(a, next.id);
  expect(third.statusCode).toBe(202);
  expect(
    await within(a, (tx) => tx.message.findUnique({ where: { id: third.json().id } })),
  ).toMatchObject({ attemptNo: 3, idempotencyKey: `${first.idempotencyKey}:3` });
  expect((await resend(b, second.id)).statusCode).toBe(404);
});

it("sends a resend to the corrected phone and offers it only while it could be sent", async () => {
  const { schoolId } = b;
  const r = await b.enroll();
  const message = await failedLesson(b, r);
  const offered = async () =>
    (await history(b, r.studentId)).items.find((m) => m.id === message.id)?.canResend;
  const student = (data: Prisma.StudentUncheckedUpdateInput) =>
    within(b, (tx) => tx.student.update({ where: { id: r.studentId }, data }));
  const account = (data: Prisma.WhatsappAccountUncheckedUpdateManyInput) =>
    within(b, (tx) => tx.whatsappAccount.updateMany({ data }));
  const original = await within(b, (tx) => tx.whatsappAccount.findFirstOrThrow());
  for (const [name, block, restore] of [
    ["opted out", () => student({ optedOutAt: now() }), () => student({ optedOutAt: null })],
    ["no consent", () => student({ whatsappOptIn: false }), () => student({ whatsappOptIn: true })],
    ["archived", () => student({ archivedAt: now() }), () => student({ archivedAt: null })],
    [
      "not connected",
      () => account({ status: "action_needed" }),
      () => account({ status: "connected" }),
    ],
    [
      "other driver",
      () => account({ driver: "meta", wabaId: "1022901", phoneNumberId: "9065403" }),
      () =>
        account({
          driver: "fake",
          wabaId: original.wabaId,
          phoneNumberId: original.phoneNumberId,
        }),
    ],
    [
      "undone",
      () =>
        within(b, (tx) =>
          tx.enrollmentLesson.updateMany({
            where: { activeTickId: message.relatedId },
            data: { activeTickId: null },
          }),
        ),
      () =>
        within(b, (tx) =>
          tx.enrollmentLesson.updateMany({
            where: { enrollmentId: r.enrollmentId, seq: 1 },
            data: { activeTickId: message.relatedId },
          }),
        ),
    ],
  ] as [string, () => Promise<unknown>, () => Promise<unknown>][]) {
    expect(await offered(), name).toBe(true);
    await block();
    expect(await offered(), name).toBe(false);
    expect(code(await resend(b, message.id)), name).toBe("MESSAGE_NOT_RESENDABLE");
    await restore();
  }
  // Only a confirmed failure of a sendable message qualifies.
  for (const data of [
    { status: "skipped", errorCode: null, skipReason: "no_opt_in" },
    { status: "delivered", errorCode: null },
    { status: "queued", errorCode: null, uncertainAt: now(), skipReason: null },
  ]) {
    await update(b, { id: message.id }, data);
    expect(await offered()).toBe(false);
    expect(code(await resend(b, message.id))).toBe("MESSAGE_NOT_RESENDABLE");
  }
  await update(b, { id: message.id }, { ...failed, uncertainAt: null });
  const legacy = await within(b, (tx) =>
    tx.message.create({
      data: {
        schoolId,
        studentId: r.studentId,
        direction: "out",
        kind: "template",
        status: "failed",
        templateName: "payment_receipt",
        relatedType: "m5_payment",
        relatedId: randomUUID(),
        idempotencyKey: randomUUID(),
      },
    }),
  );
  expect((await resend(b, legacy.id)).statusCode).toBe(404);

  // A wrong number is the usual cause. The new attempt uses the corrected one and sender.
  const generation = await within(b, (tx) => makeSignup(tx, schoolId, now()));
  await account({ generationId: generation.id });
  await student({ phoneE164: "+919999980777" });
  const { id } = (await resend(b, message.id)).json();
  expect(await within(b, (tx) => tx.message.findUnique({ where: { id } }))).toMatchObject({
    generationId: generation.id,
    recipientDigest: whatsappDigest("+919999980777", schoolId, "recipient"),
  });
});

const c = classroom({ publish });
it("lists unresolved failures and the latest delivery of each receipt", async () => {
  const { schoolId, call } = c;
  await withSchool(schoolId, (tx) => makeWhatsapp(tx, schoolId, now()));
  const r = await c.enroll(3, "Ravi");
  const other = await c.enroll(3, "Asha");
  const pay = async (enrollmentId: string) =>
    recordedSchema.parse(
      (
        await call("POST", "payments", {
          enrollmentId,
          clientRequestId: randomUUID(),
          amountPaise: 1000,
          mode: "cash",
          paidOn: "2027-01-04",
        })
      ).json(),
    );
  const [paid, silent] = [await pay(r.enrollmentId), await pay(r.enrollmentId)];
  await update(c, { relatedId: paid.paymentId }, failed);
  const receipts = async (...ids: string[]) =>
    call("GET", `whatsapp/receipts?paymentIds=${ids.join(",")}`);
  const read = async () =>
    receiptStatusesSchema.parse((await receipts(silent.paymentId, paid.paymentId)).json()).items;
  // The PDF isn't ready, so the receipt can't be sent again yet.
  expect((await read()).map((i) => [i.message?.status, i.message?.canResend])).toEqual([
    ["queued", false],
    ["failed", false],
  ]);
  await within(c, (tx) =>
    tx.receiptFile.updateMany({
      where: { paymentId: paid.paymentId },
      data: { renderStatus: "ready", pdfKey: `test/${randomUUID()}`, sha256: "a".repeat(64) },
    }),
  );
  const [, item] = await read();
  expect(item?.message?.canResend).toBe(true);
  const state = async () => whatsappStateSchema.parse((await call("GET", "whatsapp")).json());
  const lesson = await failedLesson(c, other);
  expect((await state()).failedCount).toBe(2);
  const listed = await failures(c);
  expect(listed.items.map((m) => m.studentName).sort()).toEqual(["Asha", "Ravi"]);

  const { id } = (await resend(c, item?.message?.id ?? "")).json();
  expect((await read())[1]?.message).toMatchObject({ id, status: "queued", canResend: false });
  expect((await state()).failedCount).toBe(1);
  await update(c, { id }, failed);
  expect((await failures(c)).items.map((m) => m.id).sort()).toEqual([id, lesson.id].sort());

  // Paging continues from a row even after that row was resolved.
  const [head] = (await failures(c, "?limit=1")).items;
  await update(c, { id: head?.id }, { status: "delivered", errorCode: null });
  const rest = await failures(c, `?limit=1&cursor=${head?.id}`);
  expect(rest.items.map((m) => m.id)).toEqual([id, lesson.id].filter((x) => x !== head?.id));
  await update(c, { id: head?.id }, failed);

  // An unknown outcome needs the owner's attention but can't be sent again.
  await update(c, { id: lesson.id }, { status: "queued", errorCode: null, uncertainAt: now() });
  const unclear = (await failures(c)).items.find((m) => m.id === lesson.id);
  expect(unclear).toMatchObject({ status: "uncertain", canResend: false });
  // Turning WhatsApp off for the student settles it. Old failures stop counting.
  await within(c, (tx) =>
    tx.student.update({ where: { id: other.studentId }, data: { whatsappOptIn: false } }),
  );
  expect((await failures(c)).items.map((m) => m.id)).toEqual([id]);
  setTestNow("2027-01-04T06:10:00+05:30");
  await update(c, { id }, { createdAt: new Date(+now() - 31 * 86_400_000) });
  expect((await state()).failedCount).toBe(0);

  const theirs = recordedSchema.parse(
    (
      await b.call("POST", "payments", {
        enrollmentId: (await b.enroll()).enrollmentId,
        clientRequestId: randomUUID(),
        amountPaise: 1000,
        mode: "cash",
        paidOn: "2027-01-04",
      })
    ).json(),
  );
  for (const foreign of [theirs.paymentId, randomUUID()])
    expect((await receipts(paid.paymentId, foreign)).statusCode).toBe(404);
  expect((await receipts(paid.paymentId, paid.paymentId)).statusCode).toBe(400);
  expect((await call("GET", `whatsapp/failures?cursor=${randomUUID()}`)).statusCode).toBe(404);

  // Everything stays readable for a school that can no longer write.
  await within(c, (tx) => tx.school.updateMany({ data: { planStatus: "expired" } }));
  expect((await history(c, r.studentId)).items.some((m) => m.canResend)).toBe(false);
  expect(code(await resend(c, id))).toBe("SCHOOL_READ_ONLY");
  expect((await receipts(paid.paymentId)).statusCode).toBe(200);
});
