import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { istDate } from "./calendar.ts";
import {
  exportDownloadSchema,
  feeReportQuerySchema,
  periodSchema,
  reportJobSchema,
  requestExportSchema,
} from "./contract/index.ts";
import { feeRange } from "./fee-periods.ts";
import { financialYear } from "./receipts.ts";
import { now, setTestNow } from "./time.ts";

it("maps every quarter to its FY", () => {
  const months = ["2025-04", "2025-07", "2025-10", "2026-01", "2026-04"];
  for (let i = 0; i < 4; i++) {
    const range = feeRange({ view: "quarterly", period: `2025-26-Q${i + 1}` });
    expect(range.start).toBe(`${months[i]}-01`);
    expect(range.endExclusive).toBe(`${months[i + 1]}-01`);
    expect(range.buckets).toHaveLength(3);
  }
  const fy = feeRange({ view: "yearly", period: "2099-00" });
  expect(fy.buckets).toHaveLength(12);
  expect(fy.buckets.at(-1)).toBe("2100-03-01");
  for (const [period, n] of [
    ["2024-02", 29],
    ["2100-02", 28],
    ["2025-04", 30],
    ["2026-12", 31],
  ] as const) {
    const range = feeRange({ view: "monthly", period });
    expect(range.buckets).toHaveLength(n);
    expect(range.buckets.at(-1)).toBe(`${period}-${n}`);
  }
  try {
    setTestNow("2026-03-31T18:29:59Z");
    expect(financialYear(istDate(now()))).toBe("2025-26");
    setTestNow("2026-03-31T18:30:00Z");
    expect(financialYear(istDate(now()))).toBe("2026-27");
  } finally {
    setTestNow(null);
  }
});
it("requires canonical periods and rejects tenant input and invalid paging", () => {
  const monthly = { view: "monthly", period: "2026-04" };
  expect(feeReportQuerySchema.parse(monthly)).toEqual({ ...monthly, status: "valid", limit: 25 });
  for (const fields of [
    { period: "2026-13" },
    { period: "2026-4" },
    { period: "0000-01" },
    { period: "9998-12" },
    { period: "2026-27-Q1" },
    { view: "quarterly", period: "2026-27-Q5" },
    { view: "yearly", period: "2025-27" },
    { view: "quarterly", period: "2025-27-Q1" },
    { schoolId: randomUUID() },
    { limit: 101 },
    { limit: 0 },
    { status: "all" },
    { cursor: "oops" },
  ])
    expect(feeReportQuerySchema.safeParse({ ...monthly, ...fields }).success).toBe(false);
  expect(periodSchema.safeParse({ view: "yearly", period: "2026-27" }).success).toBe(true);
  const request = { ...monthly, clientRequestId: randomUUID(), format: "xlsx" };
  expect(requestExportSchema.safeParse(request).success).toBe(true);
  expect(requestExportSchema.safeParse({ ...request, school_id: randomUUID() }).success).toBe(
    false,
  );
  expect(
    reportJobSchema.safeParse({ schoolId: randomUUID(), exportId: randomUUID(), ...monthly })
      .success,
  ).toBe(false);
});
it("validates safe matching report attachments", () => {
  const file = { kind: "local", format: "xlsx", filename: "fees-2026-04.xlsx", base64: "UEsDBA==" };
  expect(exportDownloadSchema.safeParse(file).success).toBe(true);
  for (const fields of [
    { filename: "../report.xlsx" },
    { format: "pdf" },
    { base64: "%" },
    { filename: "test.xlsx\n" },
  ])
    expect(exportDownloadSchema.safeParse({ ...file, ...fields }).success).toBe(false);
  expect(
    exportDownloadSchema.safeParse({
      kind: "s3",
      format: "pdf",
      filename: "test.pdf",
      url: "http://example.test/x",
      expiresAt: "2027-01-01T00:00:00Z",
    }).success,
  ).toBe(false);
});
