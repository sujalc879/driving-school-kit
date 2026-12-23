import { addDays, formatDate, formatINR, formatTime, istDate } from "@ds/shared";
import type { ReportDocument, ReportRow, Totals } from "@ds/shared/contract";
import { escapeText, fonts } from "../documents.js";

export function stamp(iso: string) {
  return `${formatDate(istDate(new Date(iso)))} · ${formatTime(iso)} IST`;
}
export function periodTitle(doc: ReportDocument) {
  const { start, endExclusive, view, period } = doc;
  const label =
    view === "monthly" ? formatDate(start).slice(3) : `FY ${period.replace("-Q", " Q")}`;
  return `${label}   /   ${formatDate(start)} – ${formatDate(addDays(endExclusive, -1))}`;
}
export function breakdown(doc: ReportDocument) {
  return doc.breakdown.map((row) => ({
    ...row,
    label: formatDate(row.bucket).slice(doc.view === "monthly" ? 0 : 3),
  }));
}
export const totalLabels = ["Receipts", "Cash", "UPI", "Collected"];
export const receiptLabels = [
  "Receipt",
  "Paid on",
  "Student",
  "Course",
  "Mode",
  "Amount",
  "Status",
  "Reversed",
];
function table(labels: string[], rows: string[][], numbers: number[], widths: number[]) {
  const cells = (tag: string, values: string[]) =>
    `<tr>${values.map((value, index) => `<${tag} class="${numbers.includes(index) ? "amount" : ""}">${escapeText(value)}</${tag}>`).join("")}</tr>`;
  return `<table>
  <colgroup>${widths.map((w) => `<col style="width:${w}%">`).join("")}</colgroup>
  <thead>${cells("th", labels)}</thead><tbody>${rows.map((row) => cells("td", row)).join("")}</tbody></table>`;
}

function summary(label: string, rows: (Totals & { label: string })[]) {
  const values = rows.map((row) => [
    row.label,
    String(row.receiptCount),
    formatINR(row.cashPaise),
    formatINR(row.upiPaise),
    formatINR(row.collectedPaise),
  ]);
  return table([label, ...totalLabels], values, [1, 2, 3, 4], [30, 10, 20, 20, 20]);
}
function receipts(rows: ReportRow[]) {
  const values = rows.map((row) => [
    row.receiptNo,
    formatDate(row.paidOn),
    row.studentName,
    row.courseName,
    row.mode === "upi" ? "UPI" : "Cash",
    formatINR(row.amountPaise),
    row.status === "void" ? "VOID" : "Valid",
    row.voidedAt ? stamp(row.voidedAt) : "—",
  ]);
  return values.length
    ? table(receiptLabels, values, [5], [16, 10, 16, 16, 7, 14, 7, 14])
    : "<p>No receipts.</p>";
}

export function reportHtml(doc: ReportDocument) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'">
  <title>Fee collection</title>
  <style>
    ${fonts}
    @page { size: A4 landscape; margin: 14mm; }
    body {
      margin: 0;
      font: 14px/1.45 "Noto Sans", "Noto Sans Ext", "Noto Sans Devanagari", sans-serif;
      color: #162b39;
      overflow-wrap: anywhere;
      font-variant-numeric: tabular-nums;
      -webkit-print-color-adjust: exact;
    }
    header { border-top: 6px solid #116c68; margin-bottom: 20px; }
    h1 { font-size: 1.6em; margin: 12px 0 4px; }
    h2 { font-size: 1.16em; margin: 22px 0 8px; color: #115451; break-after: avoid; }
    p { margin: 4px 0; }
    .void { color: #942d2d; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 12px; }
    thead { display: table-header-group; }
    th { background: #e9f5f2; }
    td, th { padding: 7px; vertical-align: top; text-align: left; border-bottom: 1px solid #cad7df; }
    tr { break-inside: avoid; }
    .amount { text-align: right; }
  </style>
</head>
<body>
  <header>
    <h1>${escapeText(doc.schoolName)}</h1>
    <strong>Fee collection &nbsp; / &nbsp; ${escapeText(periodTitle(doc))}</strong>
    <p>As of ${stamp(doc.asOf)}</p>
  </header>
  ${summary("Summary", [{ ...doc, label: "Valid receipts" }])}
  <p>Voided receipts excluded from totals &nbsp; <strong>${doc.voidCount}</strong></p>
  <h2>Collection by ${doc.view === "monthly" ? "day" : "month"}</h2>
  ${summary(doc.view === "monthly" ? "Day" : "Month", breakdown(doc))}
  <h2>Collection by course</h2>
  ${
    doc.courses.length
      ? summary(
          "Course",
          doc.courses.map((row) => ({ ...row, label: row.courseName })),
        )
      : "<p>No collections.</p>"
  }
  <h2>Valid receipts (${doc.receiptCount})</h2>
  ${receipts(doc.valid)}
  <h2 class="void">Voided receipts (${doc.voidCount}) · Excluded from totals</h2>
  ${receipts(doc.voided)}
</body>
</html>`;
}
