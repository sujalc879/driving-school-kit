// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import { feeRange } from "@ds/shared";
import {
  type ExportState,
  type FeeReport,
  type Period,
  periodSchema,
  type ReportRow,
  requestExportSchema,
} from "@ds/shared/contract";
import { setTestNow } from "@ds/shared/time";
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Fees from "../../../app/(owner)/fees";
import { ApiError, type RequestApi } from "../../api/client";

const sessions = vi.hoisted(() => ({
  request: vi.fn<RequestApi>(),
  identity: 1,
  state: { next: "signed_in" },
}));
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({ useRouter: () => ({}), useIsFocused: () => true }));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../../auth/context", () => ({ useAuth: () => ({ sessions }) }));

const april: Period = { view: "monthly", period: "2026-04" };
const receipt: ReportRow = {
  id: randomUUID(),
  studentName: "Diya",
  courseName: "Automatic car",
  paidOn: "2026-04-01",
  receiptNo: "DS/2026-27/0001",
  amountPaise: 175000,
  mode: "upi",
  status: "valid",
  voidedAt: null,
};
const voided: ReportRow = {
  ...receipt,
  id: randomUUID(),
  studentName: "Kabir",
  paidOn: "2026-04-02",
  receiptNo: "DS/2026-27/0002",
  amountPaise: 50000,
  status: "void",
  voidedAt: "2026-04-02T20:00:00Z",
};
const empty = { collectedPaise: 0, cashPaise: 0, upiPaise: 0, receiptCount: 0 };
const totals = { ...empty, collectedPaise: 175000, upiPaise: 175000, receiptCount: 1 };
const pending: ExportState = {
  ...april,
  id: randomUUID(),
  format: "xlsx",
  status: "pending",
  asOf: null,
  expiresAt: null,
};
const ready: ExportState = {
  ...pending,
  status: "ready",
  asOf: "2026-04-04T04:30:00Z",
  expiresAt: "2026-04-05T04:31:00Z",
};
const local = { kind: "local", filename: "fees.xlsx", format: "xlsx", base64: "UEsDBA==" };
const courseId = randomUUID();
function page(selection: Period, invalid = false): FeeReport {
  const { start, endExclusive, buckets } = feeRange(selection);
  const collected = start === "2026-04-01";
  return {
    ...selection,
    start,
    endExclusive,
    ...(collected ? totals : empty),
    breakdown: buckets.map((bucket) => ({ bucket, ...(bucket === "2026-04-01" ? totals : empty) })),
    courses: collected ? [{ ...totals, courseId, courseName: receipt.courseName }] : [],
    voidCount: collected ? 1 : 0,
    items: collected ? [invalid ? voided : receipt] : [],
    nextCursor: null,
  };
}
const reports = vi.fn<RequestApi>();
const submit = vi.fn<RequestApi>();
const poll = vi.fn<RequestApi>();
const download = vi.fn<RequestApi>();
let cache: QueryClient;
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setTestNow("2026-12-23T20:00:00+05:30");
  sessions.identity = 1;
  sessions.state.next = "signed_in";
  cache = new QueryClient();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  reports.mockImplementation(async (path) => {
    const query = new URLSearchParams(path.split("?")[1]);
    return page(
      periodSchema.parse({ view: query.get("view"), period: query.get("period") }),
      query.get("status") === "void",
    );
  });
  sessions.request.mockImplementation(async (path, options) => {
    if (path === "/v1/owner/settings")
      return {
        name: "Demo",
        today: "2026-04-04",
        readOnly: true,
        address: null,
        phone: null,
        workingDays: [1, 2],
        receiptPrefix: "DS",
        hasLogo: false,
      };
    if (path.startsWith("/v1/owner/fee-reports?")) return reports(path);
    if (path === "/v1/owner/fee-reports/exports" && options?.method === "POST")
      return submit(path, options);
    if (path.endsWith("/download")) return download(path);
    if (path.startsWith("/v1/owner/fee-reports/exports/")) return poll(path);
    throw new Error("Unexpected request");
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  cache.clear();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  setTestNow(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
const advance = async (ms = 25) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
async function render() {
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client: cache }, createElement(Fees))),
  );
  await advance();
  await advance();
}
async function click(label: string, twice = false) {
  const option = Array.from(
    container.querySelectorAll<HTMLElement>("[role=button],[role=tab],[role=checkbox]"),
  ).find((button) => button.textContent === label || button.getAttribute("aria-label") === label);
  if (!option) throw Error(`Missing ${label}: ${container.textContent}`);
  await act(async () => {
    option.click();
    if (twice) option.click();
  });
  await advance();
}
it("defaults to the server month and separates voids, zero days and financial quarters", async () => {
  await render();
  expect(container.textContent).toContain("This school is read-only");
  expect(container.textContent).toContain("01 Apr 2026 – 30 Apr 2026");
  expect(container.textContent).toContain("1 valid receipt₹1,750Cash₹0UPI₹1,750");
  expect(container.textContent).toContain("Diya");
  expect(container.textContent).not.toContain("Kabir");
  expect(container.textContent).toContain("30 Apr 20260 · ₹0");
  await click("Voided (1)");
  expect(container.textContent).not.toContain("Diya");
  expect(container.textContent).toContain("Kabir");
  expect(container.textContent).toContain("VOID · 03 Apr 2026 · 1:30 AM IST");
  await click("Quarterly");
  await click("Previous quarter");
  expect(container.textContent).toContain("Q4 · FY 2025-26");
  expect(container.textContent).toContain("01 Jan 2026 – 31 Mar 2026");
  expect(reports).toHaveBeenLastCalledWith(
    "/v1/owner/fee-reports?view=quarterly&period=2025-26-Q4&status=valid&limit=25",
  );
  await click("Yearly");
  await click("FY 2025-26 ▾");
  await click("FY 2026-27");
  expect(container.textContent).toContain("01 Apr 2026 – 31 Mar 2027");
  await click("Monthly");
  await click("Apr 2026 ▾");
  await click("‹ Earlier");
  await click("Feb 2026");
  expect(container.textContent).toContain("01 Feb 2026 – 28 Feb 2026");
  expect(container.textContent).toContain("No valid receipts");
});

it("pages each tab separately, resets changed totals and invalid cursors, and hides denied data", async () => {
  const first = { ...page(april), receiptCount: 2, nextCursor: receipt.id };
  const second = {
    ...first,
    nextCursor: null,
    items: [{ ...receipt, id: randomUUID(), studentName: "Asha" }],
  };
  reports.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  await render();
  await click("Load more receipts");
  expect(reports).toHaveBeenLastCalledWith(
    `/v1/owner/fee-reports?view=monthly&period=2026-04&status=valid&limit=25&cursor=${receipt.id}`,
  );
  expect(container.textContent).toContain("Asha");
  await click("Voided (1)");
  expect(container.textContent).not.toContain("Asha");
  reports.mockResolvedValueOnce(first).mockResolvedValueOnce({ ...second, receiptCount: 3 });
  await click("Valid (1)");
  await advance();
  expect(container.textContent).not.toContain("Asha");
  reports.mockResolvedValueOnce(first);
  await click("Refresh report");
  reports.mockRejectedValueOnce(new ApiError(404, "NOT_FOUND", "Invalid cursor."));
  await click("Load more receipts");
  await advance();
  expect(container.textContent).toContain("Diya");
  expect(container.textContent).not.toContain("Load more receipts");
  reports.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "Access denied"));
  await click("Refresh report");
  expect(container.textContent).toContain("Access denied");
  expect(container.textContent).not.toMatch(/Diya|₹|Export Excel/);
});

it("reuses an uncertain export UUID and polls pending metadata only in the foreground", async () => {
  submit
    .mockRejectedValueOnce(new TypeError("Connection lost"))
    .mockRejectedValueOnce(new ApiError(429, "RATE_LIMIT", "Try again"))
    .mockResolvedValueOnce(pending);
  poll.mockResolvedValueOnce(ready);
  await render();
  await act(async () => onlineManager.setOnline(false));
  await click("Export Excel");
  expect(submit).not.toHaveBeenCalled();
  await act(async () => onlineManager.setOnline(true));
  await advance();
  await click("Export Excel", true);
  expect(submit).toHaveBeenCalledOnce();
  await act(async () => onlineManager.setOnline(false));
  await click("Retry Excel");
  await act(async () => onlineManager.setOnline(true));
  await advance();
  expect(submit).toHaveBeenCalledOnce();
  await click("Retry Excel", true);
  expect(submit).toHaveBeenCalledTimes(2);
  await click("Retry Excel", true);
  expect(submit).toHaveBeenCalledTimes(3);
  const input = submit.mock.calls[0]?.[1]?.body;
  expect(input).toEqual({ ...april, format: "xlsx", clientRequestId: expect.any(String) });
  expect(submit.mock.calls[1]?.[1]?.body).toEqual(input);
  expect(submit.mock.calls[2]?.[1]?.body).toEqual(input);
  expect(container.textContent).toContain("Preparing Excel");
  await act(async () => focusManager.setFocused(false));
  await advance(10000);
  expect(poll).not.toHaveBeenCalled();
  await act(async () => focusManager.setFocused(true));
  await advance();
  expect(container.textContent).toContain("Data as of 04 Apr 2026 · 10:00 AM IST");
  expect(container.textContent).toContain("Download Excel");
  await advance(35000);
  expect(poll).toHaveBeenCalledOnce();
});

it("downloads authorized reports without caching the file or signed links", async () => {
  const open = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const createObjectURL = vi.fn(() => "blob:report");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL = createObjectURL;
      static override revokeObjectURL = revokeObjectURL;
    },
  );
  const signed = {
    kind: "s3",
    url: "https://example.test/private",
    filename: "fees.xlsx",
    format: "xlsx",
    expiresAt: "2026-12-23T15:00:00Z",
  };
  submit.mockResolvedValueOnce(ready);
  download
    .mockResolvedValueOnce(local)
    .mockResolvedValueOnce({ ...signed, expiresAt: "2026-12-23T14:00:00Z" })
    .mockResolvedValueOnce(signed)
    .mockRejectedValueOnce(new Error(signed.url))
    .mockRejectedValueOnce(new ApiError(410, "REPORT_EXPIRED", "Expired"));
  await render();
  await click("Export Excel");
  await click("Download Excel", true);
  expect(createObjectURL).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  await advance(1100);
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:report");
  await click("Download Excel");
  expect(download).toHaveBeenCalledTimes(3);
  expect(open).toHaveBeenCalledTimes(2);
  expect(open.mock.instances[1]).toMatchObject({ href: signed.url, referrerPolicy: "no-referrer" });
  expect(JSON.stringify(cache.getQueriesData({}))).not.toMatch(/private|UEsDBA/);
  await click("Download Excel");
  expect(container.textContent).toContain("Could not open this report");
  expect(container.textContent).not.toContain(signed.url);
  await click("Download Excel");
  expect(container.textContent).toContain("Export expired");
  expect(container.textContent).not.toContain("Download Excel");
});

it("stops pending checks when changing period and offers fresh exports after failure or expiry", async () => {
  submit
    .mockResolvedValueOnce({ ...pending, format: "pdf", status: "failed" })
    .mockResolvedValueOnce({ ...pending, id: randomUUID(), format: "pdf", status: "expired" })
    .mockResolvedValueOnce({ ...pending, id: randomUUID(), format: "pdf" });
  await render();
  await click("Export PDF");
  expect(container.textContent).toContain("shorter period");
  await click("Export PDF");
  expect(container.textContent).toContain("Export expired");
  await click("Export PDF");
  expect(container.textContent).toContain("Preparing PDF");
  expect(
    new Set(submit.mock.calls.map(([, o]) => requestExportSchema.parse(o?.body).clientRequestId))
      .size,
  ).toBe(3);
  await click("Next month");
  await advance(35000);
  expect(poll).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain("Preparing PDF");
});

it.each(["period", "session"])("discards late downloads after a %s change", async (change) => {
  const stale = Promise.withResolvers<unknown>();
  const open = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  submit.mockResolvedValueOnce(ready);
  download.mockImplementationOnce(() => stale.promise);
  await render();
  await click("Export Excel");
  await click("Download Excel");
  if (change === "period") await click("Next month");
  else {
    sessions.state.next = "signed_out";
    sessions.identity++;
    cache.clear();
  }
  stale.resolve({
    kind: "s3",
    filename: "fees.xlsx",
    format: "xlsx",
    url: "https://example.test/private",
    expiresAt: "2026-12-23T15:00:00Z",
  });
  await advance();
  expect(open).not.toHaveBeenCalled();
});

it("keeps export progress across list changes and permits a manual status check", async () => {
  submit.mockResolvedValueOnce(pending);
  poll.mockResolvedValueOnce(pending).mockResolvedValueOnce(ready);
  await render();
  await click("Export Excel");
  await click("Voided (1)");
  expect(container.textContent).toContain("Preparing Excel");
  await advance(2100);
  expect(poll).toHaveBeenCalledOnce();
  await advance(2100);
  expect(poll).toHaveBeenCalledOnce();
  await click("Check status");
  expect(poll).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("Download Excel");
  expect(container.textContent).toContain("Kabir");
});

it("updates the default period on rollover but preserves an explicit selection", async () => {
  await render();
  const shift = async (today: string) => {
    await act(async () => {
      cache.setQueryData(["owner", "settings"], (old: object) => ({ ...old, today }));
    });
    await advance();
    await advance();
  };
  await shift("2026-05-01");
  expect(container.textContent).toContain("01 May 2026 – 31 May 2026");
  await click("Previous month");
  await shift("2026-06-01");
  expect(container.textContent).toContain("01 Apr 2026 – 30 Apr 2026");
  expect(container.textContent).toContain("Diya");
});
