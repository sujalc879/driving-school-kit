import type { Platform, SignedIn } from "@ds/shared/contract";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type RequestApi } from "../api/client";
import { canOpenRole, destination, screenRole } from "./routing";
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

  it("keeps the support view apart from the admin", async () => {
    const { api, session, cache, store } = setup("web");
    const admin = { ...web, role: "admin" } as const;
    const view = (id: string) => ({
      id,
      schoolName: "City",
      expiresAt: "2027-01-04T01:00:00.000Z",
    });
    const secret = () => cache.getQueryData(["private"]);
    const fill = () => cache.setQueryData(["private"], "one realm");
    const lastCall = () => api.mock.calls.at(-1);
    const ended = new ApiError(403, "SUPPORT_VIEW_ENDED", "The support view ended.");
    expect(() => session.enterSupport(view("a"))).toThrow("Please sign in");
    api.mockResolvedValueOnce(web);
    await session.login({});
    // Only an admin has something to enter.
    expect(() => session.enterSupport(view("a"))).toThrow("Please sign in");
    api.mockResolvedValueOnce(admin);
    await session.totp({});
    fill();
    const own = session.identity;

    session.enterSupport(view("a"));
    expect(secret()).toBeUndefined();
    expect(session.identity).not.toBe(own);
    expect(destination(session.state)).toBe("/(owner)/home");
    expect(screenRole(session.state)).toBe("owner");
    for (const role of ["admin", "trainer", "owner"] as const)
      expect(canOpenRole(session.state, role)).toBe(role === "owner");

    // Owner screens keep their addresses, and the support view answers them.
    api.mockResolvedValue({ ok: true });
    await session.request("/v1/owner/students?limit=25&cursor=x");
    expect(lastCall()?.[0]).toBe("/v1/admin/support/a/owner/students?limit=25&cursor=x");
    // A write goes there too, where the server refuses it. The view stays open.
    api.mockRejectedValueOnce(new ApiError(403, "SUPPORT_READ_ONLY", "Read-only"));
    const write = session.request("/v1/owner/settings", { method: "PATCH", body: {} });
    await expect(write).rejects.toThrow("Read-only");
    expect(lastCall()?.[0]).toBe("/v1/admin/support/a/owner/settings");
    await session.request("/v1/admin/schools");
    expect(lastCall()?.[0]).toBe("/v1/admin/schools");

    // The access token is renewed after 15 minutes, in the middle of a view.
    api
      .mockRejectedValueOnce(new ApiError(401, "UNAUTHENTICATED", "Please sign in"))
      .mockResolvedValueOnce({ ...admin, accessToken: "second" })
      .mockResolvedValueOnce({ school: "City" });
    expect(await session.request("/v1/owner/settings")).toEqual({ school: "City" });
    expect(api.mock.calls.slice(-3).map(([path]) => path)).toEqual([
      "/v1/admin/support/a/owner/settings",
      "/v1/admin/auth/refresh",
      "/v1/admin/support/a/owner/settings",
    ]);
    expect(lastCall()?.[1]?.accessToken).toBe("second");

    // Leaving clears the school's data. A late answer can't bring it back.
    fill();
    let answer = (_value: unknown) => {};
    api.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const late = session.request("/v1/owner/collections");
    // Wait until it is on its way.
    await vi.waitFor(() => expect(lastCall()?.[0]).toMatch(/collections$/));
    await session.leaveSupport();
    expect(lastCall()).toEqual([
      "/v1/admin/support/a",
      { method: "DELETE", accessToken: "second" },
    ]);
    answer({ outstandingPaise: 1 });
    await expect(late).rejects.toThrow("Your session changed");
    expect(secret()).toBeUndefined();
    expect(destination(session.state)).toBe("/(admin)/schools");
    expect(session.state).not.toHaveProperty("supportEnded");
    await session.request("/v1/owner/settings");
    expect(lastCall()?.[0]).toBe("/v1/owner/settings");

    // Leaving also works offline. The server ends the view by itself.
    session.enterSupport(view("b"));
    api.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await session.leaveSupport();
    expect(destination(session.state)).toBe("/(admin)/schools");

    // The server ends a view. That answer must not close a view opened in the meantime.
    session.enterSupport(view("c"));
    let refuse = (_error: Error) => {};
    api.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    const old = session.request("/v1/owner/settings");
    await vi.waitFor(() => expect(lastCall()?.[0]).toMatch(/c\/owner/));
    session.enterSupport(view("d"));
    refuse(ended);
    await expect(old).rejects.toThrow("ended");
    expect(session.state).toMatchObject({ support: { id: "d" } });
    fill();
    api.mockRejectedValueOnce(ended);
    await expect(session.request("/v1/owner/settings")).rejects.toThrow("ended");
    expect(secret()).toBeUndefined();
    expect(session.state).toMatchObject({ next: "signed_in", role: "admin", supportEnded: true });
    expect(session.state).not.toHaveProperty("support");
    expect(destination(session.state)).toBe("/(admin)/schools");
    session.enterSupport(view("e"));
    expect(session.state).not.toHaveProperty("supportEnded");
    // Another sign-in never takes over an open view.
    api.mockResolvedValueOnce(admin);
    await session.totp({});
    expect(session.state).not.toHaveProperty("support");
    session.enterSupport(view("f"));

    // Nothing about the view is stored, so a reload starts on the admin screens.
    expect(await store.read()).toMatch(/^admin:[0-9a-f-]{36}$/);
    const reloaded = setup("web", store);
    reloaded.api.mockResolvedValueOnce(admin);
    await reloaded.session.restore();
    expect(destination(reloaded.session.state)).toBe("/(admin)/schools");
    // Signing out in that tab closes the view in this one.
    await reloaded.session.logout();
    await session.restore();
    expect(session.state).toEqual({ next: "signed_out" });
  });

  it("displays the update-required state for an unsupported client", async () => {
    const { api, session } = setup("web");
    api.mockRejectedValueOnce(new ApiError(426, "APP_UPDATE_REQUIRED", "Please update"));
    await expect(session.login({})).rejects.toThrow("Please update");
    expect(session.state.next).toBe("update_required");
  });
});
