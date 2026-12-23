import { randomUUID } from "node:crypto";
import { disconnectDatabase, withSchool } from "@ds/db";
import { resetTestDb } from "@ds/db/test";
import { FakePush } from "@ds/integrations/push";
import { ExportNotFound, type ExportStore, exportKey } from "@ds/integrations/storage";
import type { Format } from "@ds/shared/contract";
import { now, setTestNow } from "@ds/shared/time";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordPush } from "../push.js";
import { exportReport, type ReportDependencies } from "./jobs.js";
import { sweepReports } from "./sweep.js";

const start = "2026-04-04T03:00:00.000Z";
const stale = "2026-04-04T03:02:00.001Z";
const expiry = "2026-04-05T03:00:00.000Z";
beforeEach(async () => {
  await resetTestDb();
  setTestNow(start);
});
afterEach(() => setTestNow(null));
afterAll(async () => {
  await resetTestDb();
  await disconnectDatabase();
});

async function fixture(format: Format = "pdf") {
  const schoolId = randomUUID();
  const row = await withSchool(schoolId, async (tx) => {
    await tx.school.create({ data: { id: schoolId, name: "Test School", receiptPrefix: "TMS" } });
    const owner = await tx.user.create({
      data: {
        schoolId,
        name: "Owner",
        role: "owner",
        email: `${schoolId}@example.test`,
        passwordHash: randomUUID(),
      },
    });
    return tx.reportExport.create({
      data: {
        schoolId,
        requestedBy: owner.id,
        clientRequestId: randomUUID(),
        view: "monthly",
        period: "2026-04",
        format,
        createdAt: now(),
      },
    });
  });
  const { id } = row;
  const job = { schoolId, exportId: id };
  const read = () =>
    withSchool(schoolId, (tx) => tx.reportExport.findUniqueOrThrow({ where: { id } }));
  const events = () =>
    withSchool(schoolId, (tx) => tx.pushEvent.findMany({ include: { source: true } }));
  const lease = (claimId: string, claimedAt: Date) =>
    withSchool(schoolId, (tx) =>
      tx.reportExport.update({ where: { id }, data: { claimId, claimedAt } }),
    );
  const suspend = () =>
    withSchool(schoolId, (tx) =>
      tx.school.update({ where: { id: schoolId }, data: { planStatus: "suspended" } }),
    );
  const key = exportKey(schoolId, id, format);
  return { job, key, read, events, lease, suspend, ownerId: row.requestedBy };
}

type File = Awaited<ReturnType<ExportStore["read"]>>;
function fake() {
  const files = new Map<string, File>();
  const store = {
    read: vi.fn<ExportStore["read"]>(async (key) => {
      const file = files.get(key);
      if (!file) throw new ExportNotFound();
      return file;
    }),
    putIfAbsent: vi.fn<ExportStore["putIfAbsent"]>(async (key, bytes, metadata) => {
      if (files.has(key)) return "exists";
      files.set(key, { bytes, metadata, versionId: "v1" });
      return "stored";
    }),
    remove: vi.fn<ExportStore["remove"]>(async (key) => {
      files.delete(key);
    }),
  };
  const deps = {
    now,
    exportStore: () => store,
    renderWorkbook: vi.fn<ReportDependencies["renderWorkbook"]>(async () =>
      Buffer.from("PK\x03\x04workbook"),
    ),
    renderReportPdf: vi.fn<ReportDependencies["renderReportPdf"]>(async () =>
      Buffer.from("%PDF-test"),
    ),
  };
  const queue = { add: vi.fn(), getJob: vi.fn() };
  const sweep = () => sweepReports(queue, now(), deps.exportStore);
  return { store, deps, files, queue, sweep };
}

it("recovers lost and competing export jobs", async () => {
  const { job, key, read, suspend } = await fixture("xlsx");
  const { deps, store, queue, sweep } = fake();
  await suspend();
  await exportReport({ ...job, schoolId: randomUUID() }, deps);
  await exportReport({ ...job, exportId: randomUUID() }, deps);
  expect(store.read).not.toHaveBeenCalled();
  setTestNow("2026-04-04T03:02:00.000Z");
  await sweep();
  expect(queue.getJob).not.toHaveBeenCalled();
  setTestNow(stale);
  await sweep();
  expect(queue.add).toHaveBeenCalledExactlyOnceWith("report.export", job, {
    jobId: job.exportId,
    attempts: 3,
    backoff: { type: "exponential", delay: 30000 },
    removeOnComplete: true,
    removeOnFail: false,
  });
  const retained = { name: "report.export", data: job, isFailed: async () => false };
  queue.getJob.mockResolvedValue(retained);
  await sweep();
  expect(queue.add).toHaveBeenCalledOnce();
  deps.renderWorkbook.mockImplementationOnce(async () => {
    expect((await read()).claimId).toBeTruthy();
    await exportReport(job, deps);
    return Buffer.from("PK\x03\x04winner");
  });
  await Promise.all([exportReport(job, deps), exportReport(job, deps)]);
  await exportReport(job, deps);
  expect(deps.renderWorkbook).toHaveBeenCalledOnce();
  expect(deps.renderWorkbook.mock.calls[0]?.[0]).toMatchObject({
    asOf: stale,
    schoolName: "Test School",
    receiptCount: 0,
    collectedPaise: 0,
    valid: [],
    voided: [],
  });
  expect(deps.renderReportPdf).not.toHaveBeenCalled();
  expect(store.putIfAbsent).toHaveBeenCalledOnce();
  expect(await read()).toMatchObject({
    fileKey: key,
    status: "ready",
    versionId: "v1",
    claimedAt: null,
    claimId: null,
  });
});

it("fences a stale renderer and never overwrites or removes the winning file", async () => {
  const { job, read, events } = await fixture();
  const { deps, files, store } = fake();
  deps.renderReportPdf.mockImplementationOnce(async () => {
    setTestNow(stale);
    await exportReport(job, deps);
    return Buffer.from("%PDF-slow");
  });
  await exportReport(job, deps, true);
  expect(deps.renderReportPdf).toHaveBeenCalledTimes(2);
  expect(store.putIfAbsent).toHaveBeenCalledOnce();
  expect(store.remove).not.toHaveBeenCalled();
  const [winner] = files.values();
  expect(winner?.bytes).toEqual(Buffer.from("%PDF-test"));
  expect(await read()).toMatchObject({
    sha256: winner?.metadata.sha256,
    status: "ready",
    publishedAt: now(),
  });
  expect(await events()).toHaveLength(0);
});

it.each([stale, expiry])(
  "adopts a verified publication without extending expiry on retry at %s",
  async (at) => {
    const { job, read } = await fixture();
    const { deps, store, files, sweep } = fake();
    store.putIfAbsent.mockImplementationOnce(async (key, bytes, metadata) => {
      files.set(key, { bytes, metadata, versionId: "v2" });
      throw Error("lost acknowledgement");
    });
    await expect(exportReport(job, deps)).rejects.toThrow("Report export failed");
    expect(await read()).toMatchObject({ status: "pending", claimId: null, claimedAt: null });
    setTestNow(at);
    await exportReport(job, deps);
    expect(deps.renderReportPdf).toHaveBeenCalledOnce();
    expect(store.putIfAbsent).toHaveBeenCalledOnce();
    expect(await read()).toMatchObject({
      status: at === expiry ? "expired" : "ready",
      versionId: "v2",
      asOf: new Date(start),
      publishedAt: new Date(start),
      expiresAt: new Date(expiry),
    });
    setTestNow(expiry);
    await sweep();
    expect(files.size).toBe(0);
  },
);

it.each(["id", "format", "period", "timestamp", "bytes"])(
  "refuses %s mismatch and alerts only the owner once",
  async (field) => {
    const { job, events, ownerId, read } = await fixture();
    const { deps, store, files } = fake();
    store.putIfAbsent.mockImplementationOnce(async (key, bytes, metadata) => {
      files.set(key, {
        bytes: field === "bytes" ? Buffer.from("%PDF-corrupt") : bytes,
        metadata: {
          ...metadata,
          exportId: field === "id" ? randomUUID() : metadata.exportId,
          format: field === "format" ? "xlsx" : "pdf",
          period: field === "period" ? "2026-05" : "2026-04",
          publishedAt: field === "timestamp" ? expiry : start,
        },
      });
      return "exists";
    });
    for (let attempt = 1; attempt <= 3; attempt++)
      await expect(exportReport(job, deps, attempt === 3)).rejects.toThrow("Report export failed");
    await exportReport(job, deps);
    expect((await read()).status).toBe("failed");
    expect(store.putIfAbsent).toHaveBeenCalledOnce();
    expect(store.remove).not.toHaveBeenCalled();
    const alerts = await events();
    expect(alerts).toHaveLength(1);
    const [event] = alerts;
    if (!event) throw Error();
    expect(event).toMatchObject({
      recipientId: ownerId,
      kind: "report_failed",
      source: {
        action: "report_failed",
        entity: "report_export",
        entityId: job.exportId,
        actorId: null,
      },
    });
    const push = new FakePush();
    await recordPush({ schoolId: job.schoolId, eventId: event.id }, push);
    expect(push.records.get(event.id)).toEqual({
      eventId: event.id,
      recipientId: ownerId,
      kind: "report_failed",
    });
  },
);

it("protects newer claims and foreign dead letters during reconciliation", async () => {
  const { job, events, read, lease, suspend } = await fixture();
  const { queue, sweep } = fake();
  setTestNow(stale);
  const failed = { name: "report.export", data: job, isFailed: async () => true };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    for (const other of [
      { ...failed, name: "receipt.render" },
      { ...failed, data: { ...job, schoolId: randomUUID() } },
      { ...failed, data: { ...job, exportId: randomUUID() } },
    ]) {
      queue.getJob.mockResolvedValue(other);
      await sweep();
      expect((await read()).status).toBe("pending");
    }
    expect(warn).toHaveBeenCalledTimes(3);
  } finally {
    warn.mockRestore();
  }
  const token = randomUUID();
  queue.getJob.mockResolvedValueOnce({
    ...failed,
    isFailed: async () => {
      await lease(token, now());
      return true;
    },
  });
  await sweep();
  expect((await read()).claimId).toBe(token);
  queue.getJob.mockResolvedValue(failed);
  await sweep();
  expect((await read()).status).toBe("pending");
  setTestNow("2026-04-04T03:04:01.000Z");
  await Promise.all([sweep(), sweep()]);
  expect((await read()).status).toBe("failed");
  expect(queue.add).not.toHaveBeenCalled();
  const alerts = await events();
  expect(alerts).toHaveLength(1);
  const [event] = alerts;
  if (!event) throw Error();
  await suspend();
  const push = new FakePush();
  await recordPush({ schoolId: job.schoolId, eventId: event.id }, push);
  expect(push.records.size).toBe(0);
});

it("blocks misdirected report alerts to trainers", async () => {
  const {
    job: { schoolId, exportId },
  } = await fixture();
  const event = await withSchool(schoolId, async (tx) => {
    const trainer = await tx.user.create({
      data: {
        schoolId,
        name: "Trainer",
        role: "trainer",
        phoneE164: "+919999970005",
        passwordHash: randomUUID(),
      },
    });
    const source = await tx.auditLog.create({
      data: {
        schoolId,
        entity: "report_export",
        entityId: exportId,
        action: "report_failed",
      },
    });
    return tx.pushEvent.create({
      data: { schoolId, sourceId: source.id, recipientId: trainer.id, kind: "report_failed" },
    });
  });
  const push = new FakePush();
  await recordPush({ schoolId, eventId: event.id }, push);
  expect(push.records.size).toBe(0);
});

it("expires before removal and retries the exact version without touching other exports", async () => {
  const { job, read, key } = await fixture();
  const other = await fixture("xlsx");
  const { deps, store, sweep, files } = fake();
  await exportReport(job, deps);
  setTestNow("2026-04-05T02:59:00.000Z");
  await exportReport(other.job, deps);
  await sweep();
  expect((await read()).status).toBe("ready");
  const stored = files.get(key);
  if (!stored) throw Error();
  setTestNow(expiry);
  files.set(key, { ...stored, versionId: "wrong" });
  await expect(sweep()).rejects.toThrow("Report recovery incomplete");
  expect(store.remove).not.toHaveBeenCalled();
  files.set(key, stored);
  store.remove.mockRejectedValueOnce(Error("Unavailable"));
  await expect(sweep()).rejects.toThrow("Report recovery incomplete");
  expect(await read()).toMatchObject({ status: "expired", deletedAt: null });
  await sweep();
  await sweep();
  expect(store.remove.mock.calls).toEqual([
    [key, "v1"],
    [key, "v1"],
  ]);
  expect((await read()).deletedAt).toEqual(now());
  expect(files.has(other.key)).toBe(true);
  expect(files.has(key)).toBe(false);
});

it.each([false, true])(
  "removes a delayed upload after terminal cleanup, lost acknowledgment %s",
  async (lost) => {
    const { job, read, key } = await fixture();
    const { deps, store, sweep, files } = fake();
    store.putIfAbsent.mockImplementationOnce(async (path, bytes, metadata) => {
      setTestNow(stale);
      deps.renderReportPdf.mockRejectedValueOnce(Error("Unavailable"));
      await expect(exportReport(job, deps, true)).rejects.toThrow("Report export failed");
      await sweep();
      expect((await read()).deletedAt).toEqual(now());
      files.set(path, { bytes, metadata, versionId: "orphan" });
      if (lost) throw Error("Lost acknowledgment after upload");
      return "stored";
    });
    if (lost) await expect(exportReport(job, deps, true)).rejects.toThrow("Report export failed");
    else await exportReport(job, deps);
    expect(await read()).toMatchObject({ status: "failed", deletedAt: null });
    await sweep();
    expect(store.remove).toHaveBeenCalledExactlyOnceWith(key, "orphan");
    expect(files.size).toBe(0);
  },
);

it("rechecks an early failure once at 24 hours if a late uploader never returned", async () => {
  const { job, read, key } = await fixture();
  const { store, deps, files, sweep } = fake();
  store.putIfAbsent.mockRejectedValueOnce(Error("Timeout"));
  await expect(exportReport(job, deps, true)).rejects.toThrow("Report export failed");
  await sweep();
  expect(await read()).toMatchObject({ status: "failed", deletedAt: now() });
  const upload = store.putIfAbsent.mock.calls[0];
  if (!upload) throw Error();
  files.set(key, { bytes: upload[1], metadata: upload[2], versionId: "late" });
  setTestNow("2026-04-05T02:59:59.999Z");
  await sweep();
  expect(store.remove).not.toHaveBeenCalled();
  setTestNow(expiry);
  await sweep();
  expect(store.remove).toHaveBeenCalledExactlyOnceWith(key, "late");
  expect((await read()).deletedAt).toEqual(now());
  store.read.mockClear();
  setTestNow("2026-04-06T03:00:00.000Z");
  await sweep();
  expect(store.read).not.toHaveBeenCalled();
});

it("only records cleanup after an interrupted local deletion finishes", async () => {
  const { job, read, key } = await fixture();
  const { store, deps, queue } = fake();
  deps.renderReportPdf.mockRejectedValueOnce(Error("Unavailable"));
  await expect(exportReport(job, deps, true)).rejects.toThrow("Report export failed");
  const resumeRemoval = vi.fn(async (_key: string) => {}).mockRejectedValueOnce(Error("Busy"));
  const sweep = () => sweepReports(queue, now(), () => ({ ...store, resumeRemoval }));
  await expect(sweep()).rejects.toThrow("Report recovery incomplete");
  expect((await read()).deletedAt).toBeNull();
  await sweep();
  expect(resumeRemoval.mock.calls).toEqual([[key], [key]]);
  expect((await read()).deletedAt).toEqual(now());
});
