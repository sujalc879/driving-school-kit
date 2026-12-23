// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import NewStudent from "../../app/(owner)/students/new";
import { ApiError } from "../api/client";
import { scheduleDays } from "./dates";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  uuid: vi.fn(),
  slots: ["07:00", "07:30"],
}));
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({ useRouter: () => ({ replace: mocks.replace }) }));
vi.mock("expo-crypto", () => ({ randomUUID: mocks.uuid }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ sessions: { request: mocks.send } }) }));
vi.mock("@tanstack/react-query", async (actual) => ({
  ...(await actual<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: mocks.refresh }),
}));
vi.mock("../api/hooks/owner", async () => {
  const course = {
    id: crypto.randomUUID(),
    name: "City",
    feePaise: 650000,
    isActive: true,
    lessons: ["Intro"],
    classMinutes: 30,
  };
  const trainer = { id: crypto.randomUUID(), name: "Suresh", isActive: true };
  return {
    useSettings: () => ({ data: { today: "2027-01-04", name: "Test" } }),
    useOwner: () => ({
      data: { dates: ["2027-01-04"], slotStarts: mocks.slots },
    }),
    useRows: (path: string) => ({ data: path === "courses" ? [course] : [trainer] }),
  };
});
it("keeps one admission UUID and refreshes stale availability", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const id = randomUUID();
  mocks.uuid.mockReturnValue(id);
  mocks.send
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockRejectedValueOnce(new ApiError(409, "SLOT_TAKEN", "Try another time"))
    .mockRejectedValueOnce(new TypeError("response lost"))
    .mockResolvedValue({ studentId: id, enrollmentId: id });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  async function click(label: string, twice = false) {
    const el = Array.from(
      container.querySelectorAll<HTMLElement>("[role=button],[role=checkbox],button"),
    ).find((x) => x.textContent === label);
    if (!el) throw new Error(`Missing ${label}`);
    await act(async () => {
      el.click();
      if (twice) el.click();
    });
  }
  async function fill(label: string, value: string) {
    const input = container.querySelector(`[aria-label="${label}"]`);
    if (!input) throw new Error(`Missing ${label}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  try {
    await act(async () => root.render(createElement(NewStudent)));
    await fill("Student name", "Ravi");
    await fill("Phone", "9999980003");
    await fill("Date of birth (YYYY-MM-DD)", "2009-06-15");
    await click("Save");
    expect(container.textContent).toContain("Required for a student under 18");
    await click("The guardian has consented to enrollment and data use");
    await click("Consent to WhatsApp class and fee updates");
    await fill("Guardian name", "Changed guardian");
    await fill("Phone", "9999980035");
    expect(container.textContent).not.toContain("✓ The guardian");
    expect(container.textContent).not.toContain("✓ Consent to WhatsApp");
    await fill("Date of birth (YYYY-MM-DD)", "2000-06-15");
    await click("City");
    await click("Suresh");
    await click("7:00 AM");
    await fill("Start date", "2027-01-05");
    expect(container.textContent).not.toContain("✓ 7:00 AM");
    await click("7:00 AM");
    await click("Save", true);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    mocks.slots = ["07:30"];
    await act(async () => root.render(createElement(NewStudent)));
    await click("Retry admission");
    expect(mocks.send.mock.calls[1]?.[1].body).toEqual(mocks.send.mock.calls[0]?.[1].body);
    expect(mocks.refresh).toHaveBeenCalledWith({ queryKey: ["owner"] });
    expect(mocks.send.mock.calls[0]?.[1].body.firstPayment).toBeUndefined();
    expect(container.textContent).not.toContain("✓ 7:00 AM");
    await click("7:30 AM");
    await click("Record first payment");
    await fill("Discount", "500");
    await fill("Amount (₹)", "6000.01");
    await click("Save");
    expect(container.textContent).toContain("Payment exceeds the balance of ₹6,000.");
    expect(mocks.send).toHaveBeenCalledTimes(2);
    await fill("Amount (₹)", "500");
    await click("Save");
    mocks.slots = [];
    await act(async () => root.render(createElement(NewStudent)));
    await click("Retry admission", true);
    expect(mocks.send.mock.calls[3]?.[1].body).toEqual(mocks.send.mock.calls[2]?.[1].body);
    expect(mocks.send.mock.calls.map((c) => c[1].body.clientRequestId)).toEqual([id, id, id, id]);
    expect(mocks.send.mock.calls[2]?.[1].body.firstPayment).toEqual({
      amountPaise: 50000,
      mode: "cash",
      paidOn: "2027-01-04",
    });
    expect(mocks.replace).toHaveBeenCalledOnce();
    expect(mocks.replace).toHaveBeenCalledWith({
      pathname: "/(owner)/payments/[enrollmentId]",
      params: { enrollmentId: id },
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
it("shows Monday to Sunday on web and one local date on mobile", () => {
  expect(scheduleDays("2027-01-10", true)).toEqual([
    "2027-01-04",
    "2027-01-05",
    "2027-01-06",
    "2027-01-07",
    "2027-01-08",
    "2027-01-09",
    "2027-01-10",
  ]);
  expect(scheduleDays("2027-01-10", false)).toEqual(["2027-01-10"]);
});
