import { type ReportExport, withSchool } from "@ds/db";
import { type ExportStore, exportKey, exportStore } from "@ds/integrations/storage";
import { formatSchema, reportJobSchema } from "@ds/shared/contract";
import type { Queue } from "bullmq";
import { log } from "../log.js";
import { eachSchool, pageSize, pages } from "../paging.js";
import { failReport, inspectExport, staleBefore } from "./jobs.js";

export type ReportQueue = Pick<Queue, "add" | "getJob">;
type Row = Pick<ReportExport, "id" | "claimId" | "claimedAt">;

async function recover(queue: ReportQueue, schoolId: string, row: Row, at: Date) {
  const job = { schoolId, exportId: row.id };
  const retained = await queue.getJob(row.id);
  if (!retained) {
    await queue.add("report.export", job, {
      jobId: row.id,
      attempts: 3,
      backoff: { type: "exponential", delay: 30000 },
      removeOnComplete: true,
      removeOnFail: false,
    });
    return;
  }
  if (!(await retained.isFailed())) return;
  const data = reportJobSchema.safeParse(retained.data);
  if (
    retained.name !== "report.export" ||
    !data.success ||
    data.data.schoolId !== schoolId ||
    data.data.exportId !== row.id
  ) {
    log.warn("job_mismatch", { queue: "reports", schoolId, recordId: row.id });
    return;
  }
  await failReport(job, row, at);
}

async function cleanup(row: ReportExport, store: ExportStore, at: Date) {
  const { schoolId, id, status } = row;
  const key = exportKey(schoolId, id, formatSchema.parse(row.format));
  const file = await inspectExport(store, row, at);
  if (status === "expired") {
    if (
      row.fileKey !== key ||
      (file &&
        (file.versionId !== row.versionId ||
          file.sha256 !== row.sha256 ||
          +file.asOf !== row.asOf?.getTime() ||
          +file.publishedAt !== row.publishedAt?.getTime()))
    ) {
      throw Error("Export version changed");
    }
    // A versioned bucket can hide a still-existing version behind a delete marker.
    if (file || row.versionId) await store.remove(key, row.versionId ?? undefined);
  } else if (status === "failed" && file) {
    // The put may have succeeded before the final attempt lost its DB connection.
    await store.remove(key, file.versionId ?? undefined);
  }
  if (!file) await store.resumeRemoval?.(key);
  await withSchool(schoolId, (tx) =>
    tx.reportExport.updateMany({
      where: { id, status, deletedAt: null },
      data: { deletedAt: at },
    }),
  );
}

export async function sweepReports(
  queue: ReportQueue,
  at: Date,
  storage: (schoolId: string) => ExportStore = exportStore,
) {
  const before = staleBefore(at);
  const errors: unknown[] = [];
  await eachSchool(async (schoolId) => {
    await withSchool(schoolId, async (tx) => {
      await tx.reportExport.updateMany({
        where: { status: "ready", expiresAt: { lte: at } },
        data: { status: "expired" },
      });
      // A remote write can outlive both the worker and the first cleanup.
      // Recheck early failures once, even if no worker survived to request it.
      await tx.$executeRaw`
        UPDATE report_exports SET deleted_at = NULL
        WHERE status = 'failed' AND deleted_at < created_at + interval '24 hours'
          AND created_at <= ${at}::timestamptz - interval '24 hours'`;
    });
    await pages(
      (cursor) =>
        withSchool(schoolId, (tx) =>
          tx.reportExport.findMany({
            where: { id: { gt: cursor }, status: { in: ["expired", "failed"] }, deletedAt: null },
            orderBy: { id: "asc" },
            take: pageSize,
          }),
        ),
      async (row) => {
        try {
          await cleanup(row, storage(schoolId), at);
        } catch (error) {
          // An unavailable or damaged file must not starve other deletions or dispatch.
          errors.push(error);
        }
      },
    );
    await pages(
      (cursor) =>
        withSchool(schoolId, (tx) =>
          tx.reportExport.findMany({
            where: {
              id: { gt: cursor },
              status: "pending",
              createdAt: { lt: before },
              OR: [{ claimedAt: null }, { claimedAt: { lt: before } }],
            },
            select: { id: true, claimId: true, claimedAt: true },
            orderBy: { id: "asc" },
            take: pageSize,
          }),
        ),
      async (row) => {
        try {
          await recover(queue, schoolId, row, at);
        } catch (error) {
          errors.push(error);
        }
      },
    );
  });
  if (errors.length) throw new AggregateError(errors, "Report recovery incomplete");
}
