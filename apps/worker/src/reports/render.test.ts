import { randomUUID } from "node:crypto";
import { formatINR } from "@ds/shared";
import type { ReportDocument, ReportRow } from "@ds/shared/contract";
import ExcelJS from "exceljs";
import { PDFParse } from "pdf-parse";
import { afterAll, expect, it } from "vitest";
import { closePdfBrowser } from "../documents.js";
import { renderWorkbook } from "./excel.js";
import { renderReportPdf } from "./pdf.js";
import { reportHtml } from "./template.js";

afterAll(closePdfBrowser);
const asOf = "2026-04-02T21:15:00.000Z";
const unsafe = '=HYPERLINK("https://example.invalid","link")';
const courseName = 'LMV <img src="https://example.invalid"> & Car';
const valid = Array.from(
  { length: 120 },
  (_, i) =>
    ({
      id: randomUUID(),
      paidOn: "2026-03-30",
      receiptNo: `TEST/2025-26/${1000 + i}`,
      studentName: i === 0 ? unsafe : i === 1 ? "राज" : i === 2 ? "M".repeat(120) : `Student ${i}`,
      courseName,
      amountPaise: 10001,
      mode: "cash",
      status: "valid",
      voidedAt: null,
      note: "secret-note",
      upiRef: "secret-reference",
    }) satisfies ReportRow & { note: string; upiRef: string },
);
const voided = {
  ...(valid[0] as ReportRow),
  id: randomUUID(),
  studentName: "Reversed payment",
  receiptNo: "TEST/2025-26/1120",
  status: "void" as const,
  mode: "upi" as const,
  amountPaise: 50000,
  voidedAt: asOf,
  voidReason: "secret-reason",
};
const zero = { receiptCount: 0, cashPaise: 0, upiPaise: 0, collectedPaise: 0 };
const totals = { receiptCount: 120, cashPaise: 1200120, upiPaise: 0, collectedPaise: 1200120 };
const doc: ReportDocument = {
  schoolName: "Road School",
  asOf,
  view: "quarterly",
  period: "2025-26-Q4",
  start: "2026-01-01",
  endExclusive: "2026-04-01",
  ...totals,
  voidCount: 1,
  breakdown: [
    { bucket: "2026-01-01", ...zero },
    { bucket: "2026-02-01", ...zero },
    { bucket: "2026-03-01", ...totals },
  ],
  courses: [{ courseId: randomUUID(), courseName, ...totals }],
  valid,
  voided: [voided],
};

async function workbook(input: ReportDocument) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(await renderWorkbook(input)).buffer);
  return book;
}
it("exports the whole report safely in both formats", async () => {
  const book = await workbook(doc);
  expect(book.worksheets.map((w) => w.name)).toEqual(["Summary", "Receipts"]);
  const [summary, detail] = book.worksheets;
  if (!summary || !detail) throw Error();
  expect(summary.getCell("A2").value).toBe("Road School");
  expect(summary.getCell("A3").text).toContain("FY 2025-26 Q4");
  expect(summary.getCell("A4").text).toContain("03 Apr 2026 · 2:45 AM IST");
  expect(summary.getCell("B7").value).toBe(120);
  expect(summary.getCell("C7").value).toBe(12001.2);
  expect(summary.getCell("D7").value).toBe(0);
  expect(summary.getCell("E7").numFmt).toContain("₹");
  expect(summary.getCell("E7").value).toBe(12001.2);
  expect(summary.getCell("B8").value).toBe(1);
  expect(summary.getCell("A13").value).toBe("Mar 2026");
  expect(summary.getCell("E13").value).toBe(12001.2);
  expect(summary.getCell("A16").value).toBe(courseName);
  expect(detail.getCell("C3").value).toBe(unsafe);
  expect(detail.getCell("C3").formula).toBeUndefined();
  expect(detail.getCell("C3").hyperlink).toBeUndefined();
  expect(detail.getCell("C4").value).toBe("राज");
  expect(detail.getCell("B3").value).toBe("30 Mar 2026");
  expect(detail.getCell("F3").value).toBe(100.01);
  expect(detail.getCell("A122").text).toBe("TEST/2025-26/1119");
  expect(detail.getCell("A124").text).toContain("Excluded from totals");
  expect(detail.getCell("G126").text).toBe("VOID");
  expect(detail.getCell("F126").value).toBe(500);
  expect(detail.getCell("H126").text).toContain("03 Apr 2026");
  expect(JSON.stringify(detail.getSheetValues())).not.toContain("secret-");
  const html = reportHtml(doc);
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("&lt;img");
  expect(html).not.toMatch(/<img|secret-/);
  const data = await renderReportPdf(doc);
  expect(Buffer.from(data).toString("latin1")).toContain("NotoSansDevanagari");
  const pdf = new PDFParse({ data: new Uint8Array(data) });
  try {
    const { text, total, pages } = await pdf.getText();
    const compact = text.replace(/\s/g, "");
    expect(total).toBeGreaterThan(2);
    const first = pages.at(0)?.text.replace(/\s/g, "");
    const last = pages.at(-1)?.text.replace(/\s/g, "");
    expect(first).toContain("RoadSchool");
    expect(first).toContain("₹12,001.20");
    expect(first).toContain("Mar2026");
    expect(last).toContain("Voidedreceipts");
    expect(last).toContain("VOID");
    expect(last).toContain("₹500");
    expect(last).toContain("TEST/2025-26/1120");
    expect(compact.match(/TEST\/2025-26\/\d{4}/g)).toHaveLength(121);
    expect(compact).toContain("M".repeat(120));
    expect(compact).not.toContain("secret-");
    for (const page of pages.filter((page) => page.text.includes("TEST/")))
      expect(page.text).toContain("Student");
  } finally {
    await pdf.destroy();
  }
}, 30000);

it("keeps exact rupee text beyond spreadsheet precision and labels empty lists", async () => {
  const paise = Number.MAX_SAFE_INTEGER;
  const book = await workbook({ ...doc, collectedPaise: paise });
  expect(book.getWorksheet("Summary")?.getCell("E7").text).toBe(formatINR(paise));
  const empty = reportHtml({ ...doc, ...zero, valid: [], courses: [], voided: [], voidCount: 0 });
  expect(empty.match(/No receipts\./g)).toHaveLength(2);
  expect(empty).toContain("No collections.");
});
