import { type ReceiptFile, withSchool } from "@ds/db";
import { type ReceiptJob, receiptJobSchema } from "@ds/shared/contract";
import type { JobsOptions } from "bullmq";
import { log } from "../log.js";
import { eachSchool, pageSize, pages } from "../paging.js";
import { failReceipt, staleBefore } from "./jobs.js";

export type ReceiptQueue = {
  add(name: "receipt.render", data: ReceiptJob, opts: JobsOptions): Promise<unknown>;
  getJob(
    id: string,
  ): Promise<{ name: string; data: unknown; isFailed(): Promise<boolean> } | undefined>;
};

type Row = Pick<ReceiptFile, "id" | "claimId" | "claimedAt">;

export async function sweepReceipts(queue: ReceiptQueue, at: Date) {
  const before = staleBefore(at);
  await eachSchool(async (schoolId) => {
    await pages(
      (cursor) =>
        withSchool(
          schoolId,
          (tx) => tx.$queryRaw<Row[]>`
          SELECT id, claim_id AS "claimId", claimed_at AS "claimedAt"
          FROM receipt_files WHERE render_status = 'pending' AND render_input IS NOT NULL
          AND created_at < ${before} AND (claimed_at IS NULL OR claimed_at < ${before})
          AND (${cursor ?? null}::uuid IS NULL OR id > ${cursor ?? null}::uuid)
          ORDER BY id LIMIT ${pageSize}`,
        ),
      async (row) => {
        const job = { schoolId, receiptFileId: row.id };
        const retained = await queue.getJob(row.id);
        if (!retained) {
          await queue.add("receipt.render", job, {
            jobId: row.id,
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: true,
            removeOnFail: false,
          });
          return;
        }
        if (!(await retained.isFailed())) return;
        const data = receiptJobSchema.safeParse(retained.data);
        if (
          retained.name !== "receipt.render" ||
          !data.success ||
          data.data.schoolId !== schoolId ||
          data.data.receiptFileId !== row.id
        ) {
          log.warn("job_mismatch", { queue: "receipts", schoolId, recordId: row.id });
          return;
        }
        // A new claim or completion during the Redis check takes precedence.
        await failReceipt(job, row, at);
      },
    );
  });
}
