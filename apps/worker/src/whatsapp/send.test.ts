import { randomUUID } from "node:crypto";
import { disconnectDatabase, type Prisma } from "@ds/db";
import { makeSignup, resetTestDb } from "@ds/db/test";
import {
  type ReceiptMetadata,
  ReceiptNotFound,
  type ReceiptStore,
  receiptKey,
  type S3Receipts,
} from "@ds/integrations/storage";
import { FakeWhatsapp, fakeWebhook, WhatsappError } from "@ds/integrations/whatsapp";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { type ReceiptDependencies, renderReceipt } from "../receipts/jobs.js";
import { type ConnectedSchool, connectedSchool, nextPhone } from "./fixtures.js";
import { Deferred, sendMessage } from "./send.js";
import { sweepWhatsapp, type WhatsappQueue } from "./sweep.js";

const start = "2027-01-04T03:00:00.000Z";
const at = (milliseconds: number) =>
  setTestNow(new Date(+new Date(start) + milliseconds).toISOString());
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

type Learner = Awaited<ReturnType<ConnectedSchool["student"]>>;
/** A lesson message whose tick still stands. */
async function lesson(
  school: ConnectedSchool,
  student: Learner,
  data: Partial<Prisma.MessageUncheckedCreateInput> = {},
) {
  return school.message(student, { relatedId: await school.tick(student), ...data });
}
const job = (school: ConnectedSchool, messageId: string) => ({
  schoolId: school.schoolId,
  messageId,
});
const alerts = (school: ConnectedSchool) =>
  school.within((tx) => tx.pushEvent.findMany({ where: { kind: "message_failed" } }));

type Stored = { bytes: Buffer; metadata: ReceiptMetadata; versionId?: string };
/** Private storage in memory. `versioned` behaves like the S3 driver. */
function storage(versioned = false) {
  const files = new Map<string, Stored>();
  const signGet = vi.fn(
    async (key: string, seconds: number, version: string) =>
      `https://files.example.test/${encodeURIComponent(key)}?v=${version}&for=${seconds}`,
  );
  const local: ReceiptStore = {
    async putIfAbsent(key, bytes, metadata) {
      if (files.has(key)) return "exists";
      files.set(key, {
        bytes: Buffer.from(bytes),
        metadata,
        ...(versioned ? { versionId: `v${files.size + 1}` } : {}),
      });
      return "stored";
    },
    async read(key) {
      const file = files.get(key);
      if (!file) throw new ReceiptNotFound();
      return file;
    },
  };
  const store = versioned ? ({ ...local, signGet } as unknown as S3Receipts) : local;
  const deps: ReceiptDependencies = {
    now,
    renderPdf: vi.fn(async () => Buffer.from(`%PDF-${randomUUID()}`)),
    receiptStore: () => local,
    logoStore: () => ({ get: async () => Buffer.from("logo") }),
  };
  return { files, signGet, store: () => store, deps };
}

async function receipt(school: ConnectedSchool, student: Learner) {
  const paid = await school.payment(student);
  const message = await school.message(student, {
    templateName: "payment_receipt",
    relatedType: "m7_payment",
    relatedId: paid.id,
    params: {
      student: "Ravi",
      amount: "₹300",
      mode: "cash",
      receipt_no: paid.receiptNo,
      paid: "₹300",
      fee: "₹1,000",
      balance: "₹700",
    },
  });
  return { ...paid, message, render: { schoolId: school.schoolId, receiptFileId: paid.fileId } };
}

it("sends a lesson update at 60 seconds and not a millisecond before", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const message = await lesson(school, ravi, { sendAfter: new Date(+now() + 60_000) });
  const driver = new FakeWhatsapp();
  for (const early of [0, 59_999]) {
    at(early);
    await expect(sendMessage(job(school, message.id), driver, false)).rejects.toEqual(
      new Deferred(new Date("2027-01-04T03:01:00.000Z")),
    );
  }
  expect(driver.calls).toEqual([]);
  at(60_000);
  await sendMessage(job(school, message.id), driver, false);
  expect(driver.sent).toEqual([
    {
      kind: "template",
      name: "lesson_completed",
      version: 1,
      values: ["Ravi", "1", "3", "Controls", "2"],
      to: ravi.phoneE164,
      correlationId: message.id,
      documentUrl: undefined,
    },
  ]);
  expect(await school.read(message.id)).toMatchObject({
    status: "sent",
    waMessageId: `wamid.fake.${message.id}`,
    dispatchStartedAt: now(),
    claimId: null,
  });
  await sendMessage(job(school, message.id), driver, true);
  expect(driver.sent).toHaveLength(1);
});

type Change = (school: ConnectedSchool, student: Learner, tickId: string) => Promise<unknown>;
const editStudent =
  (data: Prisma.StudentUncheckedUpdateInput): Change =>
  (school, { id }) =>
    school.within((tx) => tx.student.update({ where: { id }, data }));
const editAccount =
  (data: Prisma.WhatsappAccountUncheckedUpdateInput): Change =>
  (school) =>
    school.within((tx) => tx.whatsappAccount.update({ where: { id: school.account.id }, data }));
const editTemplate =
  (data: Prisma.WhatsappTemplateUncheckedUpdateInput): Change =>
  (school) =>
    school.within((tx) =>
      tx.whatsappTemplate.updateMany({ where: { name: "lesson_completed" }, data }),
    );
const say =
  (from: (student: Learner) => { phone?: string; userId?: string }, text: string): Change =>
  (school, student) =>
    school.store({ messages: [fakeWebhook.message(now(), from(student), text)] });

it.each<[string, Change]>([
  [
    "undone",
    (school, _student, activeTickId) =>
      school.within((tx) =>
        tx.enrollmentLesson.updateMany({
          where: { activeTickId },
          data: { activeTickId: null, completedAt: null, completedBy: null },
        }),
      ),
  ],
  ["student_archived", editStudent({ archivedAt: new Date(start) })],
  ["opted_out", editStudent({ optedOutAt: new Date(start) })],
  ["no_opt_in", editStudent({ whatsappOptIn: false })],
  // Seventeen at admission. Turning eighteen later changes nothing.
  ["guardian_consent_required", editStudent({ dob: new Date("2009-01-05") })],
  ["contact_changed", editStudent({ phoneE164: "+919999910901" })],
  ["whatsapp_not_connected", editAccount({ status: "action_needed", statusReason: "x" })],
  ["whatsapp_not_connected", editAccount({ status: "connecting" })],
  ["whatsapp_not_connected", editAccount({ status: "disconnected" })],
  [
    "whatsapp_not_connected",
    editAccount({ driver: "meta", wabaId: "1022901", phoneNumberId: "1065403" }),
  ],
  [
    "sender_changed",
    (school) =>
      school.within(async (tx) => {
        const { id: generationId } = await makeSignup(tx, school.schoolId, now());
        await tx.whatsappAccount.updateMany({ data: { generationId } });
      }),
  ],
  ["template_not_approved", editTemplate({ status: "paused" })],
  ["template_not_approved", editTemplate({ status: "pending" })],
  ["template_not_approved", editTemplate({ version: 2 })],
  [
    "school_read_only",
    (school) =>
      school.within((tx) => tx.school.updateMany({ data: { planExpiresAt: new Date(start) } })),
  ],
  [
    "school_read_only",
    (school) => school.within((tx) => tx.school.updateMany({ data: { planStatus: "suspended" } })),
  ],
  // The STOP is stored, but its own job has not run yet.
  ["opted_out", say(({ phoneE164 }) => ({ phone: phoneE164 }), "stop")],
  [
    "identity_conflict",
    async (school, student) => {
      const other = await school.student({ waUserId: "IN.7", waWabaId: school.account.wabaId });
      expect(other.id).not.toBe(student.id);
      await school.receive({
        messages: [
          fakeWebhook.message(now(), { phone: student.phoneE164, userId: "IN.7" }, "Hello"),
        ],
      });
    },
  ],
])("checks the gate again right before sending: %s", async (skipReason, change) => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const message = await lesson(school, ravi);
  await change(school, ravi, message.relatedId ?? "");
  const driver = new FakeWhatsapp();
  await sendMessage(job(school, message.id), driver, false);
  expect(driver.calls).toEqual([]);
  expect(await school.read(message.id)).toMatchObject({
    status: "skipped",
    skipReason,
    claimId: null,
    dispatchStartedAt: null,
  });
  expect(await alerts(school)).toEqual([]);
});

it("blocks only the student a waiting STOP belongs to", async () => {
  const school = await connectedSchool();
  const ravi = await school.student({ waUserId: "IN.1", waWabaId: school.account.wabaId });
  const asha = await school.student();
  await say(() => ({ userId: "IN.1" }), "STOP")(school, ravi, "");
  await say(() => ({ phone: nextPhone() }), "STOP")(school, ravi, "");
  await say(() => ({ phone: asha.phoneE164 }), "Thanks")(school, asha, "");
  const driver = new FakeWhatsapp();
  const [first, second] = [await lesson(school, ravi), await lesson(school, asha)];
  await sendMessage(job(school, first.id), driver, false);
  await sendMessage(job(school, second.id), driver, false);
  expect((await school.read(first.id)).skipReason).toBe("opted_out");
  expect(driver.sent.map((sent) => sent.to)).toEqual([asha.phoneE164]);
});

it("reports the fee that is due when the course message leaves", async () => {
  const school = await connectedSchool();
  const finished = async (paise: number) => {
    const student = await school.student();
    const relatedId = await school.tick(student, 3);
    const message = await school.message(student, {
      relatedId,
      templateName: "course_completed",
      params: { student: "Ravi", total: 3, fee_status: "₹1,000 outstanding" },
    });
    if (paise) await school.payment(student, paise);
    return { student, message };
  };
  const driver = new FakeWhatsapp();
  const [part, full, reopened] = [await finished(40000), await finished(100000), await finished(0)];
  await sendMessage(job(school, part.message.id), driver, false);
  await sendMessage(job(school, full.message.id), driver, false);
  expect(driver.sent.map((sent) => "values" in sent && sent.values)).toEqual([
    ["Ravi", "3", "₹600 outstanding"],
    ["Ravi", "3", "Paid in full"],
  ]);
  expect((await school.read(full.message.id)).params).toEqual({
    student: "Ravi",
    total: 3,
    fee_status: "Paid in full",
  });
  // Undoing an earlier lesson reopens the course while the last tick stays.
  await school.within((tx) =>
    tx.enrollment.update({
      where: { id: reopened.student.enrollmentId },
      data: { status: "active" },
    }),
  );
  await sendMessage(job(school, reopened.message.id), driver, false);
  expect(await school.read(reopened.message.id)).toMatchObject({ skipReason: "undone" });
});

it("welcomes a new student only while the enrollment stands", async () => {
  const school = await connectedSchool();
  const welcome = (student: Learner) =>
    school.message(student, {
      templateName: "admission_welcome",
      relatedType: "m7_admission",
      relatedId: student.enrollmentId,
      params: {
        student: "Ravi",
        course: "Car",
        slot_time: "7:00 AM",
        start_date: "04 Jan 2027",
        trainer: "Suresh",
        balance: "₹6,000",
      },
    });
  const [ravi, asha] = [await school.student(), await school.student()];
  const [first, second] = [await welcome(ravi), await welcome(asha)];
  await school.within((tx) =>
    tx.enrollment.update({ where: { id: asha.enrollmentId }, data: { status: "cancelled" } }),
  );
  const driver = new FakeWhatsapp();
  for (const { id } of [first, second]) await sendMessage(job(school, id), driver, false);
  expect(driver.sent).toMatchObject([
    { values: ["Ravi", "Car", "7:00 AM", "04 Jan 2027", "Suresh", "₹6,000"] },
  ]);
  expect((await school.read(second.id)).skipReason).toBe("enrollment_cancelled");
});

it("attaches only the verified original, at one stored version for one hour", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const { message, render, receiptNo, id } = await receipt(school, ravi);
  const { deps, store, signGet, files } = storage(true);
  const driver = new FakeWhatsapp();
  const send = vi.spyOn(driver, "send");

  // A job that runs before the PDF exists leaves the message waiting.
  await sendMessage(job(school, message.id), driver, true, store);
  expect(await school.read(message.id)).toMatchObject({ status: "queued", claimId: null });
  // Two workers render. Only the one that publishes releases the message.
  const released = await Promise.all([renderReceipt(render, deps), renderReceipt(render, deps)]);
  expect(released.filter(Boolean)).toEqual([job(school, message.id)]);
  expect(await renderReceipt(render, deps)).toBeUndefined();

  await sendMessage(job(school, message.id), driver, false, store);
  const key = receiptKey(school.schoolId, receiptNo, "original");
  expect(signGet.mock.calls).toEqual([[key, 3600, "v1"]]);
  expect(send.mock.calls[0]?.[1]).toMatchObject({
    name: "payment_receipt",
    documentUrl: await signGet.mock.results[0]?.value,
    values: ["Ravi", "₹300", "Cash", receiptNo, "₹300", "₹1,000", "₹700"],
  });
  // The signed address exists only in memory.
  expect(JSON.stringify(await school.read(message.id))).not.toContain("files.example.test");
  expect(files.size).toBe(1);

  // A VOID copy never has a message of its own.
  await school.within(async (tx) => {
    await tx.payment.update({
      where: { id },
      data: { status: "void", voidReason: "Mistake", voidedAt: now() },
    });
  });
  const copy = await school.within(async (tx) => {
    const original = await tx.receiptFile.findFirstOrThrow({ where: { paymentId: id } });
    return tx.receiptFile.create({
      data: {
        schoolId: school.schoolId,
        paymentId: id,
        kind: "void",
        renderInput: original.renderInput ?? {},
      },
    });
  });
  expect(await renderReceipt({ ...render, receiptFileId: copy.id }, deps)).toBeUndefined();
  expect(files.size).toBe(2);
});

it("releases a receipt message once when a slow render loses its claim", async () => {
  const school = await connectedSchool();
  const { message, render } = await receipt(school, await school.student());
  const { deps } = storage();
  const winners: unknown[] = [];
  vi.mocked(deps.renderPdf).mockImplementationOnce(async () => {
    at(120_001);
    winners.push(await renderReceipt(render, deps));
    return Buffer.from("%PDF-slow");
  });
  expect(await renderReceipt(render, deps)).toBeUndefined();
  expect(winners).toEqual([job(school, message.id)]);
  expect((await school.read(message.id)).status).toBe("queued");
});

it.each<[string, (file: Stored, files: Map<string, Stored>) => void]>([
  ["changed bytes", (file) => file.bytes.write("X", 6)],
  [
    "another receipt",
    (file) => {
      file.metadata = { ...file.metadata, receiptFileId: randomUUID() };
    },
  ],
  [
    "another digest",
    (file) => {
      file.metadata = { ...file.metadata, sha256: "0".repeat(64) };
    },
  ],
  [
    "no fixed version",
    (file) => {
      file.versionId = undefined;
    },
  ],
  ["a missing file", (_file, files) => files.clear()],
])("never sends a receipt with %s and tells the owner once", async (_name, damage) => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const { message, render } = await receipt(school, ravi);
  const { deps, store, files } = storage(true);
  await renderReceipt(render, deps);
  const [file] = files.values();
  if (!file) throw Error();
  damage(file, files);
  const driver = new FakeWhatsapp();
  for (const final of [false, false, true]) {
    await expect(sendMessage(job(school, message.id), driver, final, store)).rejects.toThrow(
      "WhatsApp message could not be prepared",
    );
    expect(await school.read(message.id)).toMatchObject({
      status: final ? "failed" : "queued",
      errorCode: final ? "receipt_unavailable" : null,
      claimId: null,
    });
  }
  expect(driver.calls).toEqual([]);
  expect(await alerts(school)).toHaveLength(1);
});

it("keeps a receipt from leaving after a void, a failed PDF or from storage without links", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const { deps, store } = storage();
  const driver = new FakeWhatsapp();
  const voided = await receipt(school, ravi);
  await renderReceipt(voided.render, deps);
  // The void commits while the worker is reading the PDF.
  const reading = {
    ...store(),
    read: async (key: string) => {
      await school.within((tx) =>
        tx.payment.update({
          where: { id: voided.id },
          data: { status: "void", voidReason: "Mistake", voidedAt: now() },
        }),
      );
      return store().read(key);
    },
  };
  await sendMessage(job(school, voided.message.id), driver, false, () => reading);
  expect(await school.read(voided.message.id)).toMatchObject({ skipReason: "payment_voided" });

  const broken = await receipt(school, ravi);
  const failing = { ...deps, renderPdf: vi.fn().mockRejectedValue(new Error("printer")) };
  await expect(renderReceipt(broken.render, failing)).rejects.toThrow();
  expect((await school.read(broken.message.id)).status).toBe("queued");
  await expect(renderReceipt(broken.render, failing, true)).rejects.toThrow();
  expect(await school.read(broken.message.id)).toMatchObject({
    status: "failed",
    errorCode: "receipt_unavailable",
  });
  // The failed PDF already has its own alert.
  expect(await alerts(school)).toEqual([]);
  await sendMessage(job(school, broken.message.id), driver, false, store);
  expect(driver.calls).toEqual([]);

  // Only a simulation may use private local files.
  const live = await receipt(school, ravi);
  await renderReceipt(live.render, deps);
  const other = Object.assign(new FakeWhatsapp(), { name: "meta" }) as unknown as FakeWhatsapp;
  await expect(sendMessage(job(school, live.message.id), other, false, store)).rejects.toThrow();
  expect(other.calls).toEqual([]);
  await sendMessage(job(school, live.message.id), driver, false, store);
  expect(driver.sent).toMatchObject([{ documentUrl: "https://example.invalid/receipt.pdf" }]);
});

it("tries a definite refusal three times, then reports it once", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const busy = await lesson(school, ravi);
  const driver = new FakeWhatsapp();
  for (const final of [false, false, true]) {
    driver.failNext = new WhatsappError("meta_130429", true);
    await expect(sendMessage(job(school, busy.id), driver, final)).rejects.toThrow(
      "WhatsApp message was not accepted",
    );
  }
  expect(driver.calls).toHaveLength(3);
  expect(await school.read(busy.id)).toMatchObject({ status: "failed", errorCode: "meta_130429" });
  // A permanent refusal is final at once.
  const refused = await lesson(school, await school.student());
  driver.failNext = new WhatsappError("meta_131026");
  await sendMessage(job(school, refused.id), driver, false);
  expect(await school.read(refused.id)).toMatchObject({
    status: "failed",
    errorCode: "meta_131026",
  });
  await sendMessage(job(school, refused.id), driver, true);
  expect(driver.calls).toHaveLength(4);
  expect(await alerts(school)).toHaveLength(2);
});

it("never repeats an unknown outcome and lets Meta's report settle it", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const message = await lesson(school, ravi);
  const driver = new FakeWhatsapp();
  driver.failNext = new WhatsappError("delivery_uncertain", false, true);
  await sendMessage(job(school, message.id), driver, false);
  for (const final of [false, true]) await sendMessage(job(school, message.id), driver, final);
  at(600_000);
  const { queue, add } = fakeQueue();
  await sweepWhatsapp(queue, "fake", now());
  expect(add).not.toHaveBeenCalled();
  expect(driver.calls).toEqual(["send"]);
  expect(await school.read(message.id)).toMatchObject({
    status: "queued",
    uncertainAt: new Date(start),
    errorCode: "delivery_uncertain",
  });
  expect(await alerts(school)).toHaveLength(1);
  await school.receive({
    statuses: [
      fakeWebhook.status(now(), {
        id: "wamid.x",
        status: "delivered",
        biz_opaque_callback_data: message.id,
      }),
    ],
  });
  expect(await school.read(message.id)).toMatchObject({
    status: "delivered",
    waMessageId: "wamid.x",
    uncertainAt: null,
    errorCode: null,
  });
});

function fakeQueue() {
  const add = vi.fn(async (_name: string, _data: unknown, _options: unknown) => {});
  const queue = { add, getJob: async () => undefined } as unknown as WhatsappQueue;
  return { add, queue };
}

it("recovers a lost job, releases a broken preparation and leaves history alone", async () => {
  const school = await connectedSchool();
  const ravi = await school.student();
  const driver = new FakeWhatsapp();
  const { queue, add } = fakeQueue();
  // Rows from before delivery existed are never sent, even after connecting.
  for (const relatedType of ["m4_tick", "m5_payment", "m5_admission"]) {
    const old = await school.message(ravi, { relatedType });
    await sendMessage(job(school, old.id), driver, false);
    expect(await school.read(old.id)).toEqual(old);
  }
  const waiting = await receipt(school, ravi);
  const lost = await lesson(school, ravi);
  // This worker stopped before the marker, so another one may take over.
  const held = { claimId: randomUUID(), claimedAt: now() };
  const abandoned = await lesson(school, await school.student(), held);
  await sendMessage(job(school, abandoned.id), driver, false);
  expect(driver.calls).toEqual([]);

  at(120_001);
  await sweepWhatsapp(queue, "fake", now());
  // The receipt is still being rendered, so its message is not lost.
  expect(add.mock.calls.map(([, data]) => data)).toEqual(
    expect.arrayContaining([job(school, lost.id), job(school, abandoned.id)]),
  );
  expect(add).toHaveBeenCalledTimes(2);
  await sendMessage(job(school, abandoned.id), driver, false);
  expect(driver.calls).toEqual(["send"]);
  const { deps } = storage();
  await renderReceipt(waiting.render, deps);
  add.mockClear();
  await sweepWhatsapp(queue, "fake", now());
  expect(add.mock.calls.map(([, data]) => data)).toContainEqual(job(school, waiting.message.id));

  // A token that can't be opened breaks preparation. The claim is released for a retry.
  await school.within((tx) =>
    tx.whatsappAccount.update({
      where: { id: school.account.id },
      data: { businessTokenEnc: "v1.broken" },
    }),
  );
  await expect(sendMessage(job(school, lost.id), driver, false)).rejects.toThrow("prepared");
  expect(await school.read(lost.id)).toMatchObject({ status: "queued", claimId: null });
  await expect(sendMessage(job(school, lost.id), driver, true)).rejects.toThrow("prepared");
  expect(await school.read(lost.id)).toMatchObject({
    status: "failed",
    errorCode: "attempts_exhausted",
    dispatchStartedAt: null,
  });
  expect(driver.calls).toEqual(["send"]);
});
