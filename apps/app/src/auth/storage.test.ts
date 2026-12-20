import * as SecureStore from "expo-secure-store";
import { expect, it, vi } from "vitest";
import { credentialStore } from "./storage";

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
it("stores and clears a native refresh credential in SecureStore", async () => {
  const store = credentialStore("android");
  await store.write("dummy-refresh");
  vi.mocked(SecureStore.getItemAsync).mockResolvedValue("dummy-refresh");
  expect(await store.read()).toBe("dummy-refresh");
  await store.write(null);
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith("ds.auth.refresh", "dummy-refresh");
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith("ds.auth.refresh");
});
