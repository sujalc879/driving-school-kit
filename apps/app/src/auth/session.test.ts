import type { Platform, SignedIn } from "@ds/shared/contract";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type RequestApi } from "../api/client";
import { canOpenRole, destination } from "./routing";
import { type CredentialStore, Sessions } from "./session";

function memoryStore(): CredentialStore {
  let value: string | null = null;
  let queue = Promise.resolve();
  return {
    read: async () => value,
    write: async (update) => {
      value = update;
    },
    lock(operation) {
      const pending = queue.then(operation);
      queue = pending.then(
        () => {},
        () => {},
      );
      return pending;
    },
  };
}
const web = {
  next: "signed_in",
  platform: "web",
  expiresIn: 900,
  accessToken: "first",
  role: "owner",
} as const;
const android = { ...web, platform: "android", refreshToken: "first-refresh" } as const;
function setup(platform: Platform, store = memoryStore()) {
  const api = vi.fn<RequestApi>();
  const cache = new QueryClient();
  const session = new Sessions(platform, api, store, () => cache.clear());
  return { api, store, session, cache };
}

describe("session lifecycle", () => {
  it("routes each role, gates deep links, and keeps first change and TOTP before home", async () => {
    const { api, session, store } = setup("web");
    for (const [role, path] of [
      ["admin", "/(admin)/schools"],
      ["trainer", "/(trainer)/today"],
      ["owner", "/(owner)/home"],
    ] as const) {
      expect(destination({ ...web, role })).toBe(path);
      expect(canOpenRole({ ...web, role }, "admin")).toBe(role === "admin");
    }
    api.mockResolvedValueOnce({
      next: "enrol_totp",
      challenge: "setup",
      account: "admin@example.test",
      issuer: "Driving School",
      setupKey: "test-key",
    });
    await session.login({});
    expect(destination(session.state)).toBe("/(auth)/totp");
    expect(canOpenRole(session.state, "admin")).toBe(false);
    expect(await store.read()).toBeNull();
    api.mockResolvedValueOnce({ next: "change_password", ticket: "change" });
    await session.totp({ challenge: "setup", code: "123456" });
    expect(destination(session.state)).toBe("/(auth)/change-password");
    expect(canOpenRole(session.state, "owner")).toBe(false);
    api.mockResolvedValueOnce({ ...web, role: "admin" });
    await session.changePassword({ ticket: "change", newPassword: "test-password" });
    expect(api.mock.calls.at(-1)?.[0]).toBe("/v1/admin/auth/change-password");
    expect(await store.read()).toMatch(/^admin:/);
    expect(await store.read()).not.toContain("first");
    expect(destination(session.state)).toBe("/(admin)/schools");
  });

  it("rotates once for concurrent 401s and does not repeat a school read-only rejection", async () => {
    const { api, session, store } = setup("android");
    api.mockResolvedValueOnce(android);
    await session.login({});
    const rotating = Promise.withResolvers<SignedIn>();
    api.mockImplementation(async (path, options) => {
      if (path === "/v1/auth/refresh") return rotating.promise;
      if (options?.accessToken === "first")
        throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
      if (options?.method === "PATCH")
        throw new ApiError(403, "SCHOOL_READ_ONLY", "This school is read-only");
      return { name: "Test Motor School", readOnly: true };
    });
    const both = Promise.all([session.request("/profile"), session.request("/profile")]);
    await vi.waitFor(() =>
      expect(api.mock.calls.filter(([path]) => path === "/v1/auth/refresh")).toHaveLength(1),
    );
    rotating.resolve({ ...android, accessToken: "second", refreshToken: "second-refresh" });
    expect(await both).toHaveLength(2);
    expect(await store.read()).toBe("second-refresh");
    expect(api).toHaveBeenCalledWith("/v1/auth/refresh", {
      method: "POST",
      body: { refreshToken: "first-refresh" },
    });
    await expect(
      session.request("/profile", { method: "PATCH", body: { name: "Blocked" } }),
    ).rejects.toThrow("This school is read-only");
    expect(api.mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(1);
  });

  it("serializes web reloads across tabs and clears private data on identity change", async () => {
    const store = memoryStore();
    const first = setup("web", store);
    const second = setup("web", store);
    first.api.mockResolvedValueOnce({ ...web, role: "admin" });
    await first.session.login({});
    first.cache.setQueryData(["schools"], ["A"]);
    let active = 0;
    const refresh = vi.fn(async () => {
      expect(++active).toBe(1);
      await Promise.resolve();
      active--;
      return { ...web, role: "admin" };
    });
    const third = setup("web", store);
    second.api.mockImplementation(refresh);
    third.api.mockImplementation(refresh);
    await Promise.all([second.session.restore(), third.session.restore()]);
    expect(second.api).toHaveBeenCalledWith("/v1/admin/auth/refresh", { method: "POST", body: {} });
    expect(refresh).toHaveBeenCalledTimes(2);
    second.api.mockResolvedValueOnce(undefined);
    await second.session.logout();
    await first.session.restore();
    expect(first.cache.getQueryData(["schools"])).toBeUndefined();
    expect(first.session.state.next).toBe("signed_out");
    expect(await store.read()).toBeNull();
  });

  it("restores the Moto session, preserves it on a connection failure and clears a rejected refresh", async () => {
    const { api, store, session } = setup("android");
    await store.write("saved");
    api.mockRejectedValueOnce(new TypeError("fetch failed"));
    await session.restore();
    expect(session.state.next).toBe("restore_failed");
    expect(await store.read()).toBe("saved");
    api.mockResolvedValueOnce(android);
    await session.restore();
    expect(destination(session.state)).toBe("/(owner)/home");
    const restarted = setup("android", store);
    restarted.api.mockRejectedValueOnce(new ApiError(401, "UNAUTHENTICATED", "Please sign in"));
    await restarted.session.restore();
    expect(restarted.session.state.next).toBe("signed_out");
    expect(await store.read()).toBeNull();
  });

  it("displays the update-required state for an unsupported client", async () => {
    const { api, session } = setup("web");
    api.mockRejectedValueOnce(new ApiError(426, "APP_UPDATE_REQUIRED", "Please update"));
    await expect(session.login({})).rejects.toThrow("Please update");
    expect(session.state.next).toBe("update_required");
  });
});
