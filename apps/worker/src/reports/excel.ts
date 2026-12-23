import { formatDate, formatINR, rupeeText } from "@ds/shared";
import type { ReportDocument, ReportRow, Totals } from "@ds/shared/contract";
import ExcelJS from "exceljs";
import { breakdown, periodTitle, receiptLabels, stamp, totalLabels } from "./template.js";

function heading(sheet: ExcelJS.Worksheet, labels: string[], voided = false) {
  const row = sheet.addRow(labels);
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: voided ? "FF942D2D" : "FF115451" },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle" };
  });
  return row;
}

function money(cell: ExcelJS.Cell, paise: number) {
  // Only convert at the display boundary. Excel retains 15 significant digits.
  const text = rupeeText(paise);
  const amount = Number(text);
  if (
    String(paise).length > 15 ||
    amount.toFixed(2) !== (text.includes(".") ? text : `${text}.00`)
  ) {
    cell.value = formatINR(paise);
    return;
  }
  cell.value = amount;
  cell.numFmt = '"₹"#,##0.00';
}

function totalRow(sheet: ExcelJS.Worksheet, label: string, row: Totals) {
  const cells = sheet.addRow([label, row.receiptCount]);
  money(cells.getCell(3), row.cashPaise);
  money(cells.getCell(4), row.upiPaise);
  money(cells.getCell(5), row.collectedPaise);
}

function receipts(sheet: ExcelJS.Worksheet, label: string, rows: ReportRow[], voided = false) {
  const title = heading(sheet, [label], voided);
  sheet.mergeCells(title.number, 1, title.number, 8);
  heading(sheet, receiptLabels, voided);
  for (const row of rows) {
    // Passing strings as cell values preserves leading '=' and '+' as literal text.
    const data = sheet.addRow([
      row.receiptNo,
      formatDate(row.paidOn),
      row.studentName,
      row.courseName,
      row.mode === "upi" ? "UPI" : "Cash",
      null,
      voided ? "VOID" : "Valid",
      row.voidedAt ? stamp(row.voidedAt) : "",
    ]);
    money(data.getCell(6), row.amountPaise);
  }
}

export async function renderWorkbook(doc: ReportDocument): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet("Summary");
  const detail = book.addWorksheet("Receipts");
  for (const [sheet, widths] of [
    [summary, [36, 14, 24, 24, 24]],
    [detail, [32, 18, 30, 30, 12, 22, 13, 34]],
  ] as const) {
    sheet.columns = widths.map((width) => ({
      width,
      style: { alignment: { vertical: "middle", wrapText: true } },
    }));

    Object.assign(sheet.pageSetup, {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    });
  }
  summary.views = [{ state: "frozen", ySplit: 4 }];
  const title = heading(summary, ["Fee collection"]);
  summary.mergeCells(title.number, 1, title.number, 5);
  for (const line of [doc.schoolName, periodTitle(doc), `As of ${stamp(doc.asOf)}`]) {
    const row = summary.addRow([line]);
    summary.mergeCells(row.number, 1, row.number, 5);
    row.height = line.length > 65 ? 44 : 22;
  }
  summary.addRow([]);
  heading(summary, ["Summary", ...totalLabels]);
  totalRow(summary, "Valid receipts", doc);
  summary.addRow(["Voided receipts excluded", doc.voidCount]);
  summary.addRow([]);
  heading(summary, [doc.view === "monthly" ? "Day" : "Month", ...totalLabels]);
  for (const row of breakdown(doc)) totalRow(summary, row.label, row);
  summary.addRow([]);
  heading(summary, ["Course", ...totalLabels]);
  for (const course of doc.courses) totalRow(summary, course.courseName, course);
  receipts(detail, `Valid receipts (${doc.receiptCount})`, doc.valid);
  detail.addRow([]);
  receipts(detail, `Voided receipts (${doc.voidCount}) · Excluded from totals`, doc.voided, true);
  return new Uint8Array(await book.xlsx.writeBuffer());
}
