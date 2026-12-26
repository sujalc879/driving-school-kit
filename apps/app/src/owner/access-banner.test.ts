// @vitest-environment jsdom
import type { SchoolAccess } from "@ds/shared/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OwnerLayout from "../../app/(owner)/_layout";
import { ReadOnlyNotice } from "../trainer/common";
import { Page } from "../ui/forms";
import { accessText } from "./access-banner";

const mocks = vi.hoisted(() => ({ request: vi.fn(), role: "owner" }));
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", async () => {
  const { createElement } = await import("react");
  const { Page } = await import("../ui/forms");
  return {
    // Any owner screen. It knows nothing about plans.
    Slot: () => createElement(Page, { title: "Courses" }, "Two courses"),
    Redirect: () => "Redirected",
    Link: () => null,
    usePathname: () => "/courses",
    useRouter: () => ({}),
  };
});
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    sessions: { platform: "web", request: mocks.request },
    state: { next: "signed_in", role: mocks.role },
  }),
}));

const open: SchoolAccess = { readOnly: false, reason: null, lastUsableDate: null };
const expired: SchoolAccess = { readOnly: true, reason: "expired", lastUsableDate: "2026-12-08" };
let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mocks.role = "owner";
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  client.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
async function show(access: SchoolAccess) {
  mocks.request.mockResolvedValue(access);
  await client.invalidateQueries();
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(OwnerLayout))),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  return container.textContent;
}

it("explains why the school is read-only on every owner screen", async () => {
  expect(await show(open)).toBe("CoursesTwo courses");
  expect(await show(expired)).toBe(
    "Your plan ended on 08 Dec 2026You can still view and export everything, but you can't make changes. Contact us to renew.CoursesTwo courses",
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("08 Dec 2026");
  expect(mocks.request).toHaveBeenCalledWith("/v1/owner/access", expect.anything());
  mocks.role = "trainer";
  await show(expired);
  expect(container.textContent).toBe("Redirected");
});

it("adapts the words to what happened", () => {
  expect(accessText(open)).toBeNull();
  expect(accessText({ ...expired, lastUsableDate: null })?.title).toBe("Your plan has ended");
  expect(accessText({ ...expired, reason: "suspended", lastUsableDate: null })).toEqual({
    title: "Your school is suspended",
    body: "You can still view and export everything, but you can't make changes. Contact us.",
  });
  // The contact comes from the build's settings and is never part of this repository.
  expect(accessText(expired, "")?.body).toMatch(/Contact us to renew\.$/);
  expect(accessText(expired, "help@example.test")?.body).toMatch(
    /Contact us to renew: help@example\.test\.$/,
  );
});

it("tells a trainer what it means without mentioning plans", async () => {
  const text = async (owner: boolean) => {
    await act(async () =>
      root.render(
        createElement(Page, { title: "Today" }, createElement(ReadOnlyNotice, { owner })),
      ),
    );
    return container.textContent;
  };
  expect(await text(false)).toBe(
    "TodayThis school is read-only. You can see your classes, but you can't record lessons or changes. Ask the school owner.",
  );
  expect(container.textContent).not.toMatch(/plan|renew|subscription|pay|fee|suspended|expired/i);
  expect(await text(true)).toBe("TodayThis school is read-only");
});
