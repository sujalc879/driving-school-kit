import { createHash, randomUUID } from "node:crypto";
import { type ReportExport, reportDocument, type Tx, withSchool } from "@ds/db";
import { ExportNotFound, type ExportStore, exportKey, exportStore } from "@ds/integrations/storage";
import {
  type ExportMetadata,
  exportMetadataSchema,
  formatSchema,
  periodSchema,
  type ReportJob,
} from "@ds/shared/contract";
import { now } from "@ds/shared/time";
import { renderWorkbook } from "./excel.js";
import { renderReportPdf } from "./pdf.js";

export type ReportDependencies = {
  now: typeof now;
  exportStore: (schoolId: string) => ExportStore;
  renderWorkbook: typeof renderWorkbook;
  renderReportPdf: typeof renderReportPdf;
};
const defaults: ReportDependencies = { now, exportStore, renderWorkbook, renderReportPdf };

type Claim = Pick<ReportExport, "claimId" | "claimedAt">;
const release = { claimId: null, claimedAt: null };
const pending = (id: string, { claimId, claimedAt }: Claim) => ({
  id,
  status: "pending",
  claimId,
  claimedAt,
});
export const staleBefore = (at: Date) => new Date(+at - 120000);
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export async function failReport({ schoolId, exportId: id }: ReportJob, claim: Claim, at: Date) {
  await withSchool(schoolId, async (tx) => {
    const [failed] = await tx.reportExport.updateManyAndReturn({
      where: pending(id, claim),
      data: { ...release, status: "failed" },
      select: { requestedBy: true },
    });
    if (!failed) return;
    const audit = await tx.auditLog.create({
      data: { schoolId, entity: "report_export", entityId: id, action: "report_failed", at },
    });
    const owner = await tx.user.findFirst({
      where: { id: failed.requestedBy, role: "owner", isActive: true },
      select: { id: true },
    });
    if (owner)
      await tx.pushEvent.create({
        data: {
          schoolId,
          sourceId: audit.id,
          recipientId: owner.id,
          kind: "report_failed",
          createdAt: at,
        },
      });
  });
}

// Retries adopt the verified original snapshot, even when the ledger has since changed.
export async function inspectExport(store: ExportStore, row: ReportExport, at: Date) {
  const fileKey = exportKey(row.schoolId, row.id, formatSchema.parse(row.format));
  const file = await store.read(fileKey).catch((error) => {
    if (error instanceof ExportNotFound) return;
    throw error;
  });
  if (!file) return;
  const { metadata, bytes, versionId } = file;
  const data = exportMetadataSchema.parse(metadata);
  const asOf = new Date(data.asOf);
  const publishedAt = new Date(data.publishedAt);
  if (
    data.exportId !== row.id ||
    data.format !== row.format ||
    data.view !== row.view ||
    data.period !== row.period ||
    asOf < row.createdAt ||
    publishedAt < asOf ||
    publishedAt > at ||
    data.sha256 !== digest(bytes) ||
    ("signGet" in store && (!versionId || versionId === "null"))
  ) {
    throw Error("Invalid published report");
  }
  return {
    fileKey,
    asOf,
    publishedAt,
    expiresAt: new Date(+publishedAt + 86400000),
    sha256: data.sha256,
    versionId: versionId ?? null,
  };
}

async function publish(row: ReportExport, deps: ReportDependencies) {
  const { schoolId, id } = row;
  const period = periodSchema.parse({ view: row.view, period: row.period });
  const format = formatSchema.parse(row.format);
  const key = exportKey(schoolId, id, format);
  const store = deps.exportStore(schoolId);
  const existing = await inspectExport(store, row, deps.now());
  if (existing) return existing;

  const doc = await withSchool(schoolId, (tx) => reportDocument(tx, period, deps.now()), {
    timeoutMs: 30000,
    operation: "fees.export",
    isolationLevel: "RepeatableRead",
  });
  const bytes = await (format === "xlsx" ? deps.renderWorkbook(doc) : deps.renderReportPdf(doc));
  // A worker can lose its claim during rendering. Never start a new upload if it has.
  const current = await withSchool(schoolId, (tx) =>
    tx.reportExport.findFirst({
      where: pending(id, row),
      select: { id: true },
    }),
  );
  if (!current) return;
  const metadata: ExportMetadata = {
    ...period,
    format,
    exportId: id,
    asOf: doc.asOf,
    publishedAt: deps.now().toISOString(),
    sha256: digest(bytes),
  };
  const outcome = await store.putIfAbsent(key, bytes, metadata);
  const file = await inspectExport(store, row, deps.now());
  if (
    !file ||
    (outcome === "stored" &&
      (file.sha256 !== metadata.sha256 ||
        file.asOf.toISOString() !== metadata.asOf ||
        file.publishedAt.toISOString() !== metadata.publishedAt))
  ) {
    throw Error("Report verification failed");
  }
  return file;
}

// A late upload may finish even after its worker lost the response. The sweeper
// checks the terminal request and the stored identity before deleting anything.
function recheckCleanup(tx: Tx, id: string) {
  return tx.reportExport.updateMany({
    where: { id, status: { in: ["failed", "expired"] }, deletedAt: { not: null } },
    data: { deletedAt: null },
  });
}

export async function exportReport(
  job: ReportJob,
  deps: ReportDependencies = defaults,
  finalAttempt = false,
) {
  const { schoolId, exportId: id } = job;
  const claim = { claimId: randomUUID(), claimedAt: deps.now() };
  const where = pending(id, claim);
  try {
    const [row] = await withSchool(schoolId, (tx) =>
      tx.reportExport.updateManyAndReturn({
        where: {
          id,
          status: "pending",
          OR: [{ claimedAt: null }, { claimedAt: { lt: staleBefore(claim.claimedAt) } }],
        },
        data: claim,
      }),
    );
    if (!row) return;
    const file = await publish(row, deps);
    if (!file) return;
    const status = file.expiresAt <= deps.now() ? "expired" : "ready";
    await withSchool(schoolId, async (tx) => {
      const finished = await tx.reportExport.updateMany({
        where,
        data: { ...file, ...release, status },
      });
      if (!finished.count) await recheckCleanup(tx, id);
    });
  } catch (cause) {
    if (finalAttempt) await failReport(job, claim, deps.now());
    await withSchool(schoolId, async (tx) => {
      if (!finalAttempt) await tx.reportExport.updateMany({ where, data: release });
      await recheckCleanup(tx, id);
    });
    throw Error("Report export failed", { cause });
  }
}
