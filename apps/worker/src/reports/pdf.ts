import type { ReportDocument } from "@ds/shared/contract";
import { printHtml } from "../documents.js";
import { reportHtml } from "./template.js";
export function renderReportPdf(doc: ReportDocument): Promise<Uint8Array> {
  return printHtml(reportHtml(doc));
}
