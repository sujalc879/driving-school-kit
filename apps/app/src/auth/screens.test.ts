// @vitest-environment jsdom
import type { Role, SchoolProfile } from "@ds/shared/contract";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import Home from "../../app/(owner)/home";
import Today from "../../app/(trainer)/today";
import { ApiError } from "../api/client";
import { RoleGuard } from "./guards";
import { continueTo, signInFrom } from "./routing";

const fixtures = vi.hoisted(() => ({
  platform: "android",
  role: "owner" as Role,
  profile: { name: "Test Motor School", readOnly: true } as SchoolProfile,
  requestSave: vi.fn(),
  reload: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn() },
  path: "/home",
  signedOut: false,
  redirect: vi.fn(),
  resend: vi.fn(),
}));

vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({
  useRouter: () => fixtures.router,
  usePathname: () => fixtures.path,
  Slot: () => "Allowed",
  Redirect: ({ href }: { href: unknown }) => {
    fixtures.redirect(href);
    return "Redirected";
  },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../api/hooks/trainer", () => ({
  useAttention: () => ({ data: [] }),
  useToday: () => ({ data: [], first: { day: "2027-01-04" } }),
}));
vi.mock("./context", () => ({
  useAuth: () => ({
    sessions: { platform: fixtures.platform },
    state: fixtures.signedOut ? { next: "signed_out" } : { next: "signed_in", role: fixtures.role },
  }),
}));
vi.mock("../api/hooks/payments", () => ({
  useCollections: () => ({
    data: { today: "2027-01-04", todayPaise: 200000, monthPaise: 325000, outstandingPaise: 400000 },
    refetch: fixtures.reload,
  }),
}));
vi.mock("../api/hooks/whatsapp", () => ({
  useWhatsapp: () => ({
    data: { status: "action_needed", reason: "billing_missing", failedCount: 1, driver: "fake" },
  }),
  useMessageFailures: () => ({
    data: {
      pages: [
        {
          items: [
            {
              id: "message",
              studentId: "ravi",
              studentName: "Ravi",
              createdAt: "2027-01-04T01:35:00.000Z",
              template: "payment_receipt",
              status: "failed",
              reason: "meta_131026",
              paymentId: "payment",
              canResend: true,
            },
          ],
          nextCursor: null,
        },
      ],
    },
  }),
  useResendMessage: () => ({ resend: fixtures.resend, disabled: false, error: "" }),
}));
vi.mock("../api/hooks/schools", () => ({
  useSchoolProfile: () => ({ data: fixtures.profile, refetch: fixtures.reload }),
  useSaveProfile: () => ({ mutateAsync: fixtures.requestSave }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("routes each role and preserves the read-only Save error", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const click = (label: string) =>
    act(async () => {
      const el = Array.from(container.querySelectorAll<HTMLElement>('[role="button"],button')).find(
        (el) => el.textContent === label,
      );
      if (!el) throw new Error(`Missing button: ${label}`);
      el.click();
    });
  try {
    await act(async () => root.render(createElement(RoleGuard, { requiredRole: "admin" })));
    expect(container.textContent).toContain("Use the web");
    await act(async () => root.render(createElement(RoleGuard, { requiredRole: "trainer" })));
    expect(container.textContent).toBe("Redirected");
    await act(async () => root.render(createElement(Home)));
    expect(container.textContent).toContain("Test Motor School");
    expect(container.textContent).toContain("Schedule");
    expect(container.textContent).toContain("Collections · 04 Jan 2027");
    expect(container.textContent).toContain("Today₹2,000");
    expect(container.textContent).toContain("This month₹3,250");
    expect(container.textContent).toContain("Outstanding₹4,000");
    expect(container.textContent).toContain("WhatsApp · Needs attention");
    expect(container.textContent).toContain("Add a payment method in Meta.");
    expect(container.textContent).toContain("1 message needs attention");
    expect(container.textContent).toContain("Ravi · Payment receipt04 Jan 2027 · 7:05 AM");
    expect(container.textContent).toContain("Failed · this number can't receive it");
    // The school is read-only here, so nothing can be sent again.
    await click("Resend payment receipt");
    expect(fixtures.resend).not.toHaveBeenCalled();
    await click("Open student");
    expect(fixtures.router.push).toHaveBeenCalledWith({
      pathname: "/(owner)/students/[id]",
      params: { id: "ravi" },
    });
    await click("Fee collection ›Reports and exports");
    expect(fixtures.router.push).toHaveBeenCalledWith("/(owner)/fees");
    await click("Edit school name");
    const field = container.querySelector<HTMLInputElement>('input[aria-label="School name"]');
    if (!field) throw new Error("School name field is missing");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        field,
        "Blocked change",
      );
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    fixtures.requestSave.mockRejectedValue(
      new ApiError(403, "SCHOOL_READ_ONLY", "This school is read-only"),
    );
    await click("Save");
    expect(fixtures.requestSave).toHaveBeenCalledWith({ name: "Blocked change" });
    expect(container.textContent).toContain("This school is read-only");
    expect(field.value).toBe("Blocked change");
    await click("Reload school");
    expect(container.textContent).toContain("Test Motor School");
    expect(container.querySelector("input")).toBeNull();
    fixtures.role = "trainer";
    await act(async () => root.render(createElement(RoleGuard, { requiredRole: "owner" })));
    expect(container.textContent).toBe("Redirected");
    expect(fixtures.redirect).toHaveBeenLastCalledWith("/(trainer)/today");
    // The mobile app can open this page in a browser where nobody is signed in.
    fixtures.signedOut = true;
    fixtures.path = "/settings/whatsapp";
    await act(async () => root.render(createElement(RoleGuard, { requiredRole: "owner" })));
    expect(fixtures.redirect).toHaveBeenLastCalledWith({
      pathname: "/(auth)/login",
      params: { next: "whatsapp" },
    });
    fixtures.signedOut = false;
    await act(async () => root.render(createElement(Today)));
    expect(container.textContent).toContain("Today");
    expect(container.textContent).not.toMatch(
      /fee|payment|balance|collection|export|whatsapp|message/i,
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("continues to WhatsApp settings only for an owner who came from that page", () => {
  const signedOut = { next: "signed_out" } as const;
  expect(signInFrom(signedOut, "/settings/whatsapp")).toEqual({
    pathname: "/(auth)/login",
    params: { next: "whatsapp" },
  });
  expect(signInFrom(signedOut, "/settings")).toBe("/(auth)/login");
  const signedIn = (role: Role) =>
    ({ next: "signed_in", role, platform: "web", accessToken: "a", expiresIn: 900 }) as const;
  expect(continueTo(signedIn("owner"), "whatsapp")).toBe("/(owner)/settings/whatsapp");
  expect(continueTo(signedIn("trainer"), "whatsapp")).toBe("/(trainer)/today");
  for (const next of [undefined, "", "/admin", "https://evil.example"])
    expect(continueTo(signedIn("owner"), next)).toBe("/(owner)/home");
});
