import type { ReportExport, Tx } from "@ds/db";
import type { ExportState, RequestExport } from "@ds/shared/contract";
import { enqueueReport } from "../../../plugins/after-commit.js";
import { AppError } from "../../../plugins/errors.js";
import { type Actor, audit } from "../common.js";
import { exportStateSchema } from "./schema.js";

export { feeReport } from "@ds/db";

function state(row: ReportExport, at: Date): ExportState {
  return exportStateSchema.parse({
    id: row.id,
    view: row.view,
    period: row.period,
    format: row.format,
    status: row.expiresAt && at >= row.expiresAt ? "expired" : row.status,
    asOf: row.asOf?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  });
}

export async function exportState(tx: Tx, id: string, at: Date): Promise<ExportState> {
  // There is one owner per school. Exclude requests made by a previous owner.
  const row = await tx.reportExport.findFirstOrThrow({
    where: { id, requester: { role: "owner", isActive: true } },
  });
  return state(row, at);
}

export async function replayExport(
  tx: Tx,
  input: RequestExport,
  who: Actor,
): Promise<ExportState | null> {
  const row = await tx.reportExport.findUnique({
    where: {
      schoolId_clientRequestId: { schoolId: who.schoolId, clientRequestId: input.clientRequestId },
    },
  });
  if (!row) return null;
  if (
    row.requestedBy !== who.actorId ||
    row.view !== input.view ||
    row.period !== input.period ||
    row.format !== input.format
  )
    throw new AppError(
      409,
      "REQUEST_CONFLICT",
      "This request was already used for a different export.",
    );
  return state(row, who.at);
}

export async function requestExport(
  tx: Tx,
  input: RequestExport,
  who: Actor,
): Promise<{ created: boolean; result: ExportState }> {
  const prior = await replayExport(tx, input, who);
  if (prior) return { created: false, result: prior };
  const row = await tx.reportExport.create({
    data: {
      ...input,
      schoolId: who.schoolId,
      requestedBy: who.actorId,
      createdAt: who.at,
    },
  });
  await audit(tx, who, "report_export", row.id, "create", undefined, {
    view: row.view,
    period: row.period,
    format: row.format,
  });
  enqueueReport(tx, { schoolId: who.schoolId, exportId: row.id });
  return { created: true, result: state(row, who.at) };
}
