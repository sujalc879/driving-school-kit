// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import SettingsPage from "../../app/(owner)/settings/index";

const state = vi.hoisted(() => ({
  settings: {
    name: "City",
    address: null,
    phone: null,
    workingDays: [1, 2],
    receiptPrefix: "CAR",
    readOnly: false,
    hasLogo: false,
    today: "2027-01-04",
  },
  send: vi.fn(),
}));
vi.mock("react-native", () => vi.importActual("react-native-web"));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaView: (await import("react-native")).View,
}));
vi.mock("expo-router", () => ({ useRouter: () => ({}) }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("./holidays", () => ({ Holidays: () => null }));
vi.mock("../api/hooks/owner", async () => {
  const { useAction } = await import("../ui/forms");
  return {
    useOwner: () => ({}),
    useSettings: () => ({ data: state.settings }),
    useWrite: () => ({ ...useAction(), send: state.send }),
  };
});
it("patches only changed fields and resets working days to the server response", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const click = async (label: string) => {
    const node = Array.from(
      container.querySelectorAll<HTMLElement>("[role=button],[role=checkbox],button"),
    ).find((el) => el.textContent === label);
    if (!node) throw new Error(label);
    await act(async () => node.click());
  };
  try {
    await act(async () => root.render(createElement(SettingsPage)));
    const address = container.querySelector('[aria-label="Address"]');
    if (!address) throw new Error("Missing address");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        address,
        "Updated",
      );
      address.dispatchEvent(new Event("input", { bubbles: true }));
    });
    state.send.mockResolvedValue({ ...state.settings, address: "Updated", workingDays: [1, 3] });
    await click("Save settings");
    expect(state.send.mock.calls[0]?.[2]).toEqual({ address: "Updated" });
    expect(container.textContent).toContain("✓ Wed");
    await click("Tue");
    await click("Save settings");
    expect(state.send.mock.calls[1]?.[2]).toEqual({ workingDays: [1, 2, 3] });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
