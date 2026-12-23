import { createHash, randomUUID } from "node:crypto";
import { disconnectDatabase, withSchool } from "@ds/db";
import { makeEnrollment, makeStudent, resetTestDb } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { ReceiptNotFound, type ReceiptStore, receiptKey } from "@ds/integrations/storage";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordPush } from "../push.js";
import { type ReceiptDependencies, renderReceipt } from "./jobs.js";
import { type ReceiptQueue, sweepReceipts } from "./sweep.js";

const start = "2027-01-04T03:00:00.000Z";
const later = "2027-01-04T03:02:00.001Z";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

const snapshot = {
  version: 1,
  origin: "payment",
  schoolName: "Original school",
  address: "Original address",
  studentName: "Original student",
  courseName: "Original course",
  feePaise: 100000,
  discountPaise: 0,
  paidPaise: 30000,
  balancePaise: 70000,
} as const;
const receiptNo = "TMS/2026-27/0001";

async function fixture(input: "current" | "legacy" | "invalid" = "current") {
  const schoolId = randomUUID();
  const logoKey = `schools/${schoolId}/logos/${randomUUID()}.png`;
  const { ownerId, paymentId, id } = await withSchool(schoolId, async (tx) => {
    await tx.school.create({
      data: { id: schoolId, name: "Renamed school", receiptPrefix: "NEW" },
    });
    const owner = await tx.user.create({
      data: {
        schoolId,
        role: "owner",
        name: "Owner",
        email: "example@example.test",
        passwordHash: randomUUID(),
      },
    });
    const trainer = await tx.user.create({
      data: {
        schoolId,
        role: "trainer",
        name: "Trainer",
        phoneE164: "+919999970003",
        passwordHash: randomUUID(),
      },
    });
    const student = await makeStudent(tx, schoolId, "+919999970001", "Renamed student");
    const course = await tx.course.create({
      data: { schoolId, name: "Renamed course", feePaise: 20 },
    });
    const enrollment = await makeEnrollment(tx, {
      schoolId,
      trainerId: trainer.id,
      studentId: student.id,
      courseId: course.id,
    });
    const payment = await tx.payment.create({
      data: {
        schoolId,
        receiptNo,
        mode: "cash",
        paidOn: new Date("2027-01-04"),
        enrollmentId: enrollment.id,
        amountPaise: 30000,
        recordedBy: owner.id,
        note: "Private",
        clientRequestId: randomUUID(),
        createdAt: now(),
      },
    });
    const file = await tx.receiptFile.create({
      data: {
        schoolId,
        paymentId: payment.id,
        kind: "original",
        createdAt: now(),
        logoKey,
        renderInput:
          input === "legacy" ? undefined : input === "invalid" ? { version: 2 } : snapshot,
      },
    });
    return { ownerId: owner.id, paymentId: payment.id, id: file.id };
  });

  const read = (fileId = id) =>
    withSchool(schoolId, (tx) => tx.receiptFile.findUniqueOrThrow({ where: { id: fileId } }));
  const lease = (claimId: string, claimedAt: Date) =>
    withSchool(schoolId, (tx) =>
      tx.receiptFile.update({ where: { id }, data: { claimId, claimedAt } }),
    );
  const events = () =>
    withSchool(schoolId, (tx) => tx.pushEvent.findMany({ include: { source: true } }));
  const reverse = (pdfKey?: string) =>
    withSchool(schoolId, async (tx) => {
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: "void", voidReason: "Correction", voidedAt: now() },
      });
      return tx.receiptFile.create({
        data: {
          schoolId,
          paymentId,
          kind: "void",
          pdfKey,
          createdAt: now(),
          logoKey,
          renderInput: snapshot,
        },
      });
    });
  return {
    id,
    job: { schoolId, receiptFileId: id },
    ownerId,
    logoKey,
    read,
    lease,
    events,
    reverse,
  };
}

type Stored = Awaited<ReturnType<ReceiptStore["read"]>>;
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function fakes() {
  const files = new Map<string, Stored>();
  const read = vi.fn<ReceiptStore["read"]>(async (key) => {
    const file = files.get(key);
    if (!file) throw new ReceiptNotFound();
    return file;
  });
  const putIfAbsent = vi.fn<ReceiptStore["putIfAbsent"]>(async (key, bytes, metadata) => {
    if (files.has(key)) return "exists";
    files.set(key, { bytes, metadata });
    return "stored";
  });
  const get = vi.fn(async () => Buffer.from("logo"));
  const renderPdf = vi.fn<ReceiptDependencies["renderPdf"]>(async () =>
    Buffer.from(`%PDF-${randomUUID()}`),
  );
  const deps = {
    now,
    renderPdf,
    receiptStore: () => ({ read, putIfAbsent }),
    logoStore: () => ({ get }),
  };
  return { files, read, putIfAbsent, get, renderPdf, deps };
}
function queue() {
  return {
    add: vi.fn<ReceiptQueue["add"]>().mockResolvedValue(undefined),
    getJob: vi.fn<ReceiptQueue["getJob"]>().mockResolvedValue(undefined),
  };
}

it("keeps the original snapshot and stored bytes when a void races the first render", async () => {
  const { job, reverse, read, logoKey } = await fixture();
  const { deps, get, renderPdf, files } = fakes();
  await renderReceipt({ ...job, schoolId: randomUUID() }, deps);
  await renderReceipt({ ...job, receiptFileId: randomUUID() }, deps);
  expect(renderPdf).not.toHaveBeenCalled();
  let voidId = "";
  renderPdf.mockImplementationOnce(async () => {
    // A separate transaction sees the committed claim and can void without waiting for printing.
    expect((await read()).claimId).toBeTruthy();
    voidId = (await reverse()).id;
    return Buffer.from("%PDF-original");
  });
  await Promise.all([renderReceipt(job, deps), renderReceipt(job, deps)]);
  const original = await read();
  const pdfKey = receiptKey(job.schoolId, receiptNo, "original");
  expect(original).toMatchObject({ pdfKey, renderStatus: "ready", claimId: null, claimedAt: null });
  const copy = { ...job, receiptFileId: voidId };
  await renderReceipt(copy, deps);
  await renderReceipt(copy, deps);
  await renderReceipt(job, deps);
  expect(get).toHaveBeenCalledWith(logoKey);
  expect(renderPdf).toHaveBeenCalledTimes(2);
  const doc = {
    ...snapshot,
    receiptNo,
    amountPaise: 30000,
    mode: "cash",
    paidOn: "2027-01-04",
    upiRef: null,
  };
  expect(renderPdf.mock.calls).toEqual([
    [{ ...doc, kind: "original" }, Buffer.from("logo")],
    [{ ...doc, kind: "void", voidReason: "Correction", voidedAt: start }, Buffer.from("logo")],
  ]);
  expect(await read()).toEqual(original);
  expect(files.get(pdfKey)?.bytes).toEqual(Buffer.from("%PDF-original"));
  expect(original.sha256).toBe(digest(Buffer.from("%PDF-original")));
  const other = await read(voidId);
  expect(other.pdfKey).toBe(receiptKey(job.schoolId, receiptNo, "void"));
  expect(other.sha256).not.toBe(original.sha256);
  expect(files.size).toBe(2);
});

it("adopts the published bytes after a real database write failure even if later voided", async () => {
  const { job, reverse, read } = await fixture();
  const { deps, files, putIfAbsent, renderPdf, get } = fakes();
  let conflict = "";
  putIfAbsent.mockImplementationOnce(async (key, bytes, metadata) => {
    files.set(key, { bytes, metadata });
    // Reserve the unique key on a pending fixture to force a failed ready transaction.
    conflict = (await reverse(key)).id;
    return "stored";
  });
  await expect(renderReceipt(job, deps)).rejects.toThrow("Receipt rendering failed");
  expect(await read()).toMatchObject({ renderStatus: "pending", claimId: null, pdfKey: null });
  await withSchool(job.schoolId, (tx) =>
    tx.receiptFile.update({
      where: { id: conflict },
      data: { pdfKey: null },
    }),
  );
  await renderReceipt(job, deps);
  const [published] = files.values();
  if (!published) throw Error();
  expect(await read()).toMatchObject({ renderStatus: "ready", sha256: digest(published.bytes) });
  expect(get).toHaveBeenCalledOnce();
  expect(renderPdf).toHaveBeenCalledOnce();
  expect(putIfAbsent).toHaveBeenCalledOnce();
});

it("takes over an abandoned render, adopts the winning bytes and ignores the slow print", async () => {
  const { job, read, events } = await fixture();
  const { deps, renderPdf, putIfAbsent } = fakes();
  const winner = Buffer.from("%PDF-winner");
  renderPdf
    .mockImplementationOnce(async () => {
      const first = await read();
      await renderReceipt(job, deps);
      expect(await read()).toEqual(first);
      setTestNow(later);
      await renderReceipt(job, deps);
      return Buffer.from("%PDF-slow");
    })
    .mockResolvedValueOnce(winner);
  await renderReceipt(job, deps, true);
  expect(putIfAbsent).toHaveBeenCalledTimes(2);
  expect(await read()).toMatchObject({ renderStatus: "ready", sha256: digest(winner) });
  expect(await events()).toHaveLength(0);
});

it.each(["file", "input", "bytes"])(
  "quarantines a mismatch in stored %s without overwriting",
  async (field) => {
    const { job, read, events } = await fixture();
    const { deps, files, putIfAbsent, renderPdf } = fakes();
    putIfAbsent.mockImplementationOnce(async (key, bytes, metadata) => {
      files.set(key, {
        bytes: field === "bytes" ? Buffer.from("%PDF-different") : bytes,
        metadata: {
          ...metadata,
          receiptFileId: field === "file" ? randomUUID() : metadata.receiptFileId,
          inputSha256: field === "input" ? "0".repeat(64) : metadata.inputSha256,
        },
      });
      return "exists";
    });
    for (let i = 1; i <= 3; i++) {
      await expect(renderReceipt(job, deps, i === 3)).rejects.toThrow("Receipt rendering failed");
      expect(await read()).toMatchObject({
        renderStatus: i === 3 ? "failed" : "pending",
        claimId: null,
        sha256: null,
      });
    }
    await renderReceipt(job, deps);
    expect(renderPdf).toHaveBeenCalledOnce();
    expect(putIfAbsent).toHaveBeenCalledOnce();
    expect(await events()).toHaveLength(1);
  },
);

it("releases a failed private read, fails once on exhaustion and sends only an owner alert", async () => {
  const { id, job, ownerId, read, events } = await fixture();
  const { deps, read: fetch, renderPdf } = fakes();
  fetch.mockRejectedValue(new Error("private failure"));
  await expect(renderReceipt(job, deps)).rejects.toThrow("Receipt rendering failed");
  expect(await read()).toMatchObject({ renderStatus: "pending", claimedAt: null });
  await expect(renderReceipt(job, deps, true)).rejects.toThrow("Receipt rendering failed");
  await renderReceipt(job, deps);
  expect(renderPdf).not.toHaveBeenCalled();
  expect(await read()).toMatchObject({ renderStatus: "failed", claimId: null });
  const alerts = await events();
  expect(alerts).toHaveLength(1);
  const alert = alerts[0];
  if (!alert) throw Error();
  expect(alert).toMatchObject({
    recipientId: ownerId,
    kind: "receipt_failed",
    source: { entity: "receipt_file", action: "receipt_failed", entityId: id, actorId: null },
  });
  const fake = new FakePush();
  await recordPush({ schoolId: job.schoolId, eventId: alert.id }, fake);
  expect(fake.records.get(alert.id)).toEqual({
    eventId: alert.id,
    recipientId: ownerId,
    kind: "receipt_failed",
  });
});

it.each(["legacy", "invalid"] as const)(
  "never renders a %s receipt without usable inputs",
  async (state) => {
    const { job, read } = await fixture(state);
    const { deps, renderPdf, get } = fakes();
    if (state === "legacy") await renderReceipt(job, deps);
    else await expect(renderReceipt(job, deps, true)).rejects.toThrow();
    expect((await read()).renderStatus).toBe(state === "legacy" ? "pending" : "failed");
    setTestNow(later);
    const q = queue();
    await sweepReceipts(q, now());
    expect(q.getJob).not.toHaveBeenCalled();
    expect(renderPdf).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  },
);

it("recovers missing jobs strictly after two minutes and respects newer claims", async () => {
  const { id, job, lease } = await fixture();
  const q = queue();
  setTestNow("2027-01-04T03:02:00.000Z");
  await sweepReceipts(q, now());
  expect(q.getJob).not.toHaveBeenCalled();
  setTestNow(later);
  await sweepReceipts(q, now());
  expect(q.add).toHaveBeenCalledExactlyOnceWith("receipt.render", job, {
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    jobId: id,
    removeOnComplete: true,
    removeOnFail: false,
  });
  await lease(randomUUID(), now());
  await sweepReceipts(q, now());
  expect(q.getJob).toHaveBeenCalledOnce();
  setTestNow("2027-01-04T03:04:01.000Z");
  await sweepReceipts(q, now());
  expect(q.add).toHaveBeenCalledTimes(2);
});

it("preserves active and foreign jobs and reconciles only a matching dead letter once", async () => {
  const { id, job, read, events } = await fixture();
  const q = queue();
  const retained = { name: "receipt.render", data: job, isFailed: async () => true };
  setTestNow(later);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    for (const other of [
      { ...retained, isFailed: async () => false },
      { ...retained, name: "push.send" },
      { ...retained, data: { ...job, schoolId: randomUUID() } },
      { ...retained, data: { ...job, receiptFileId: randomUUID() } },
    ]) {
      q.getJob.mockResolvedValue(other);
      await sweepReceipts(q, now());
      expect((await read()).renderStatus).toBe("pending");
    }
    expect(warn).toHaveBeenCalledTimes(3);
  } finally {
    warn.mockRestore();
  }
  q.getJob.mockResolvedValue(retained);
  await Promise.all([sweepReceipts(q, now()), sweepReceipts(q, now())]);
  expect(q.getJob).toHaveBeenCalledWith(id);
  expect(q.add).not.toHaveBeenCalled();
  expect((await read()).renderStatus).toBe("failed");
  expect(await events()).toHaveLength(1);
});

it.each(["token", "timestamp"])(
  "checks the exact scanned %s before marking an exhausted claim failed",
  async (field) => {
    const { job, lease, read, events } = await fixture();
    const token = randomUUID();
    const at = now();
    await lease(token, at);
    const q = queue();
    setTestNow(later);
    const claimId = field === "token" ? randomUUID() : token;
    const claimedAt = field === "timestamp" ? now() : at;
    const isFailed = vi.fn(async () => {
      await lease(claimId, claimedAt);
      return true;
    });
    q.getJob.mockResolvedValue({ name: "receipt.render", data: job, isFailed });
    await sweepReceipts(q, now());
    expect(isFailed).toHaveBeenCalledOnce();
    expect(await read()).toMatchObject({ claimId, claimedAt, renderStatus: "pending" });
    expect(await events()).toHaveLength(0);
  },
);

it.each(["success", "error", "terminal"])(
  "ignores a late %s after a replacement worker acquires the row",
  async (outcome) => {
    const { job, lease, read, events } = await fixture();
    const { deps, renderPdf } = fakes();
    const claimId = randomUUID();
    renderPdf.mockImplementationOnce(async () => {
      setTestNow(later);
      await lease(claimId, now());
      if (outcome !== "success") throw new Error("Late print");
      return Buffer.from("%PDF-old");
    });
    const result = renderReceipt(job, deps, outcome === "terminal");
    if (outcome === "success") await result;
    else await expect(result).rejects.toThrow("Receipt rendering failed");
    expect(await read()).toMatchObject({
      claimId,
      claimedAt: now(),
      renderStatus: "pending",
      pdfKey: null,
    });
    expect(await events()).toHaveLength(0);
  },
);

it("blocks a misaddressed receipt alert before it reaches a trainer", async () => {
  const { job, id } = await fixture();
  const { schoolId } = job;
  const push = await withSchool(schoolId, async (tx) => {
    const trainer = await tx.user.findFirstOrThrow({ where: { role: "trainer" } });
    const source = await tx.auditLog.create({
      data: { schoolId, action: "receipt_failed", entity: "receipt_file", entityId: id },
    });
    return tx.pushEvent.create({
      data: { schoolId, recipientId: trainer.id, sourceId: source.id, kind: "receipt_failed" },
    });
  });
  const fake = new FakePush();
  await recordPush({ schoolId, eventId: push.id }, fake);
  expect(fake.records.size).toBe(0);
  const row = await withSchool(schoolId, (tx) =>
    tx.pushEvent.findUniqueOrThrow({ where: { id: push.id } }),
  );
  expect(row.status).toBe("skipped");
});
