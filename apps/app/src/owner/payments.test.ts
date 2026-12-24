// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import type { MessageView, PaymentItem, PaymentPage } from "@ds/shared/contract";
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
import Payments from "../../app/(owner)/payments/[enrollmentId]";
import { ApiError, type RequestApi } from "../api/client";

const request = vi.hoisted(() => vi.fn<RequestApi>());
const enrollmentId = randomUUID();
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    useRouter: () => ({}),
    useLocalSearchParams: () => ({ enrollmentId }),
    useFocusEffect: (fn: () => void) => useEffect(fn, [fn]),
    useIsFocused: () => true,
  };
});
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ sessions: { identity: 1, state: { next: "signed_in" }, request } }),
}));

const today = "2027-01-04";
const fileId = randomUUID();
const paymentId = randomUUID();
const receiptNo = "TMS/2026-27/0001";
const item: PaymentItem = {
  id: paymentId,
  receiptNo,
  amountPaise: 200000,
  mode: "cash",
  paidOn: today,
  status: "valid",
  voidedAt: null,
  voidReason: null,
  messageStatus: "queued",
  files: [{ id: fileId, kind: "original", renderStatus: "ready", missingInputs: false }],
};
const settings = {
  name: "Test",
  address: null,
  phone: null,
  workingDays: [1, 2],
  receiptPrefix: "TMS",
  hasLogo: false,
  readOnly: false,
  today,
};
const blank: PaymentPage = {
  studentId: randomUUID(),
  studentName: "Ravi",
  courseName: "Manual",
  archived: false,
  status: "active",
  today,
  readOnly: false,
  feePaise: 650000,
  discountPaise: 50000,
  paidPaise: 0,
  balancePaise: 600000,
  items: [],
  nextCursor: null,
};
const delivery: MessageView = {
  id: randomUUID(),
  studentId: blank.studentId,
  createdAt: "2027-01-04T01:25:00.000Z",
  template: "payment_receipt",
  status: "delivered",
  reason: null,
  paymentId,
  canResend: false,
};
let page: PaymentPage;
let message: MessageView | null;
let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
const write = vi.fn<RequestApi>();
const download = vi.fn<RequestApi>();
const reads = () => request.mock.calls.filter(([path]) => path.includes("/payments?"));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setTestNow("2027-01-04T06:55:00+05:30");
  client = new QueryClient();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  page = structuredClone(blank);
  message = null;
  request.mockImplementation(async (path, options) => {
    if (path === "/v1/owner/settings") return settings;
    if (options?.method === "POST") return write(path, options);
    if (path.endsWith("/download")) return download(path, options);
    if (path.includes("/whatsapp/receipts?paymentIds="))
      return {
        items: (path.split("=")[1] ?? "").split(",").map((id) => ({
          paymentId: id,
          message: id === paymentId ? message : null,
        })),
      };
    if (path.includes("/payments?")) return page;
    throw new Error("Unexpected request");
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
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
    root.render(createElement(QueryClientProvider, { client }, createElement(Payments))),
  );
  await advance();
}
function button(label: string) {
  const button = Array.from(
    container.querySelectorAll<HTMLElement>("[role=button],[role=checkbox],button"),
  ).find((el) => el.textContent === label);
  if (!button) throw Error(`Missing ${label} · ${container.textContent}`);
  return button;
}
async function click(label: string, twice = false) {
  const element = button(label);
  await act(async () => {
    element.click();
    if (twice) element.click();
  });
  await advance();
}
async function fill(label: string, value: string) {
  const input = container.querySelector(`[aria-label="${label}"]`);
  if (!input) throw new Error(`Missing ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("retries an uncertain payment without a second save after timeout, a new balance and reconnect", async () => {
  write
    .mockImplementationOnce(async (_, options) => {
      page = {
        ...page,
        balancePaise: 0,
        paidPaise: 600000,
        items: [{ ...item, amountPaise: 600000, mode: "upi" }],
      };
      return new Promise((_, reject) =>
        options?.signal?.addEventListener("abort", () => reject(new TypeError("timeout"))),
      );
    })
    .mockRejectedValueOnce(new ApiError(408, "TIMEOUT", "Timeout"))
    .mockResolvedValue({ paymentId, enrollmentId, receiptNo, originalFileId: fileId });
  await render();
  await click("Record payment");
  await fill("Amount (₹)", "6000.01");
  await click("Save payment");
  expect(container.textContent).toContain("Payment exceeds the balance of ₹6,000.");
  await fill("Amount (₹)", "6000");
  await fill("Payment date (YYYY-MM-DD)", "2027-01-05");
  await click("Save payment");
  expect(container.textContent).toContain("Payment date cannot be in the future");
  await fill("Payment date (YYYY-MM-DD)", today);
  await click("UPI");
  await fill("UPI reference (optional)", " synthetic ");
  await act(async () => onlineManager.setOnline(false));
  await click("Save payment");
  expect(write).not.toHaveBeenCalled();
  await act(async () => onlineManager.setOnline(true));
  await advance();
  expect(write).not.toHaveBeenCalled();
  await click("Save payment", true);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0]?.[1]?.body).toEqual({
    clientRequestId: expect.any(String),
    enrollmentId,
    mode: "upi",
    upiRef: "synthetic",
    amountPaise: 600000,
    paidOn: today,
  });
  await advance(20000);
  for (const status of [408, 429]) {
    request.mockRejectedValueOnce(new ApiError(status, "TRANSIENT", "Try later"));
    await click("Refresh payments");
    expect(container.textContent).toContain("Retry payment");
  }
  await click("Refresh payments");
  expect(container.textContent).toContain("₹0 due");
  expect(container.querySelector("input")).toBeNull();
  await click("Retry payment");
  await click("Retry payment", true);
  expect(write).toHaveBeenCalledTimes(3);
  expect(write.mock.calls[1]?.[1]?.body).toEqual(write.mock.calls[0]?.[1]?.body);
  expect(write.mock.calls[2]?.[1]?.body).toEqual(write.mock.calls[0]?.[1]?.body);
  expect(container.textContent).toContain("Payment recorded · TMS/2026-27/0001");
  expect(container.textContent).not.toContain("Retry payment");
});

it("keeps the archived reversal reason on a retry and shows both PDFs", async () => {
  page = {
    ...page,
    archived: true,
    status: "cancelled",
    items: [item],
    paidPaise: 200000,
    balancePaise: 400000,
  };
  const voidedAt = "2027-01-04T02:00:00Z";
  const voidFileId = randomUUID();
  write
    .mockRejectedValueOnce(new ApiError(503, "SERVICE_UNAVAILABLE", "Connection lost"))
    .mockImplementationOnce(async () => {
      page = {
        ...page,
        items: [
          {
            ...item,
            status: "void",
            voidedAt,
            voidReason: "Wrong amount",
            messageStatus: "skipped",
            files: [
              ...item.files,
              { id: voidFileId, kind: "void", renderStatus: "ready", missingInputs: false },
            ],
          },
        ],
        paidPaise: 0,
        balancePaise: 600000,
      };
      message = { ...delivery, status: "skipped", reason: "payment_voided" };
      return { paymentId, voidedAt, voidFileId };
    });
  message = delivery;
  await render();
  expect(container.textContent).not.toContain("Record payment");
  expect(container.textContent).toContain("WhatsApp · Delivered");
  await click("Void");
  expect(container.textContent).toContain("This student is archived");
  await click("Confirm void");
  expect(write).not.toHaveBeenCalled();
  await fill("Reason for void", " Wrong amount ");
  await click("Confirm void", true);
  await click("Retry void", true);
  expect(write).toHaveBeenCalledTimes(2);
  for (const [path, options] of write.mock.calls) {
    expect(path).toBe(`/v1/owner/payments/${paymentId}/void`);
    expect(options?.body).toEqual({ reason: "Wrong amount" });
  }
  expect(container.textContent).toContain("₹6,000 due");
  expect(container.textContent).toContain("Voided 04 Jan 2027 · Wrong amount");
  expect(container.textContent).toContain("Download original PDF");
  expect(container.textContent).toContain("Download VOID PDF");
  expect(container.textContent).toContain("WhatsApp · Not sent · the payment was voided");
});

it("offers a legacy original and warns before a reversal without a printable copy", async () => {
  const files = item.files.map((file) => ({ ...file, missingInputs: true }));
  page = { ...page, items: [{ ...item, files }] };
  await render();
  expect(container.textContent).toContain("Download original PDF");
  await click("Void");
  expect(container.textContent).toContain("A VOID PDF is unavailable for this historical receipt.");
  expect(container.textContent).not.toContain("A separate VOID copy will be issued.");
});

it("polls only renderable pending receipts in the foreground and hides cached data after access loss", async () => {
  const pending = {
    ...item,
    files: [{ id: fileId, kind: "original", renderStatus: "pending", missingInputs: false }],
  } satisfies PaymentItem;
  page = { ...page, items: [pending] };
  await render();
  expect(container.textContent).toContain("Preparing original PDF");
  await act(async () => focusManager.setFocused(false));
  await advance(8000);
  expect(reads()).toHaveLength(1);
  await act(async () => focusManager.setFocused(true));
  await advance();
  const before = reads().length;
  page = {
    ...page,
    items: [
      {
        ...pending,
        files: [{ id: fileId, kind: "original", renderStatus: "pending", missingInputs: true }],
      },
      {
        ...pending,
        id: randomUUID(),
        files: [
          { id: randomUUID(), kind: "original", renderStatus: "failed", missingInputs: false },
        ],
      },
    ],
  };
  await advance(4200);
  expect(reads()).toHaveLength(before + 1);
  expect(container.textContent).toContain("Historical receipt unavailable");
  expect(container.textContent).toContain("Failed to create original PDF");
  await advance(30000);
  expect(reads()).toHaveLength(before + 1);
  request.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "Access denied"));
  await click("Refresh payments");
  expect(container.textContent).toContain("Access denied");
  expect(container.textContent).not.toContain(receiptNo);
  expect(container.textContent).not.toContain("Ravi");
});

it("allows read-only downloads, revokes web blobs and renews expired links without caching them", async () => {
  page = { ...page, readOnly: true, items: [item] };
  const clickAnchor = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const createObjectURL = vi.fn(() => "blob:local");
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
    filename: "receipt.pdf",
    url: "https://example.test/signed",
    expiresAt: "2027-01-04T02:45:00Z",
  };
  download
    .mockResolvedValueOnce({ kind: "local", filename: "receipt.pdf", base64: "JVBERg==" })
    .mockResolvedValueOnce({ ...signed, expiresAt: "2027-01-03T02:45:00Z" })
    .mockResolvedValueOnce(signed);
  await render();
  await click("Void");
  await click("Record payment");
  expect(container.textContent).not.toMatch(/Confirm void|Save payment/);
  await click("Download original PDF");
  await advance(1100);
  expect(createObjectURL).toHaveBeenCalledOnce();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:local");
  await click("Download original PDF");
  expect(download).toHaveBeenCalledTimes(3);
  expect(clickAnchor).toHaveBeenCalledTimes(2);
  expect(clickAnchor.mock.instances[1]).toMatchObject({ href: signed.url });
  expect(JSON.stringify(client.getQueriesData({}))).not.toMatch(/signed|JVBERg/);
});

it("loads older receipts by cursor while keeping the first page totals", async () => {
  page = { ...page, items: [item], nextCursor: item.id, paidPaise: 200000, balancePaise: 400000 };
  await render();
  expect(reads()).toHaveLength(1);
  request.mockResolvedValueOnce({
    ...page,
    items: [{ ...item, id: randomUUID(), receiptNo: "TMS/2025-26/0001", paidOn: "2026-01-01" }],
    nextCursor: null,
    paidPaise: 300000,
    balancePaise: 300000,
  });
  await click("Load more payments");
  expect(reads().map(([url]) => url)).toEqual([
    `/v1/owner/enrollments/${enrollmentId}/payments?limit=25`,
    `/v1/owner/enrollments/${enrollmentId}/payments?limit=25&cursor=${item.id}`,
  ]);
  expect(container.textContent).toContain("₹4,000 due");
  expect(container.textContent).toContain(receiptNo);
  expect(container.textContent).toContain("TMS/2025-26/0001");
  expect(container.textContent).not.toContain("Load more payments");
});

it("closes a confirmed form before the background balance refresh finishes", async () => {
  await render();
  await click("Record payment");
  await fill("Amount (₹)", "100.25");
  await click("UPI");
  await fill("UPI reference (optional)", "discarded");
  await click("Cash");
  const deferred = Promise.withResolvers<PaymentPage>();
  write.mockImplementationOnce(async () => {
    request.mockImplementation(async (path) =>
      path.endsWith("/settings") ? settings : deferred.promise,
    );
    return { paymentId, enrollmentId, receiptNo, originalFileId: fileId };
  });
  await click("Save payment", true);
  expect(container.textContent).toContain("Payment recorded");
  expect(container.querySelector("input")).toBeNull();
  expect(write).toHaveBeenCalledOnce();
  expect(write.mock.calls[0]?.[1]?.body).toEqual({
    amountPaise: 10025,
    mode: "cash",
    paidOn: today,
    clientRequestId: expect.any(String),
    enrollmentId,
  });
  deferred.resolve({ ...page, paidPaise: 10025, balancePaise: 589975 });
  await advance();
  expect(container.textContent).toContain("₹5,899.75 due");
});
