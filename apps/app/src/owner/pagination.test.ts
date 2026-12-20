// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Students from "../../app/(owner)/students/index";

const request = vi.hoisted(() => vi.fn());
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({ useRouter: () => ({}) }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ sessions: { request } }) }));

it("fetches student pages on demand, debounces search and drops the old cursor", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const cursor = randomUUID();
  const row = {
    id: cursor,
    name: "First",
    phone: "+919999980100",
    balancePaise: 100,
    archivedAt: null,
  };
  const urls: string[] = [];
  request.mockImplementation(async (url: string) => {
    if (url.endsWith("/settings"))
      return {
        name: "City",
        address: null,
        phone: null,
        workingDays: [1, 2],
        receiptPrefix: "CAR",
        readOnly: false,
        hasLogo: false,
        today: "2027-01-04",
      };
    urls.push(url);
    if (url.includes("q=")) return { items: [], nextCursor: null };
    if (url.includes("cursor="))
      return { items: [{ ...row, id: randomUUID(), name: "Second" }], nextCursor: null };
    return { items: [row], nextCursor: cursor };
  });
  const advance = async (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  try {
    await act(async () =>
      root.render(createElement(QueryClientProvider, { client }, createElement(Students))),
    );
    await advance(25);
    expect(urls).toEqual(["/v1/owner/students?limit=25"]);
    const more = Array.from(container.querySelectorAll<HTMLElement>("[role=button],button")).find(
      (el) => el.textContent === "Load more students",
    );
    if (!more) throw new Error("Missing load more button");
    await act(async () => more.click());
    await advance(25);
    expect(urls[1]).toBe(`/v1/owner/students?limit=25&cursor=${cursor}`);
    expect(container.textContent).toContain("First");
    expect(container.textContent).toContain("Second");
    expect(container.textContent).not.toContain("Load more students");
    const input = container.querySelector('[aria-label="Search students"]');
    if (!input) throw new Error("Missing search");
    for (const value of ["R", "Ra", "Ravi"]) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await advance(100);
    }
    expect(urls).toHaveLength(2);
    await advance(201);
    await advance(25);
    expect(urls.slice(2)).toEqual(["/v1/owner/students?q=Ravi&limit=25"]);
    expect(container.textContent).toContain("No students found.");
    expect(container.textContent).not.toContain("Second");
  } finally {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
