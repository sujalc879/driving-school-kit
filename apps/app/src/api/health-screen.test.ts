// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import HomeScreen from "../../app/health";

vi.mock("expo-network", () => ({ useNetworkState: vi.fn() }));
vi.mock("react-native", () => vi.importActual("react-native-web"));

it("shows a paused health check and recovers automatically on reconnect", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("EXPO_PUBLIC_API_URL", "http://api.example.test:4000");
  const firstRequest = Promise.withResolvers<Response>();
  const request = vi
    .fn()
    .mockReturnValueOnce(firstRequest.promise)
    .mockResolvedValue(Response.json({ status: "ok" }));
  vi.stubGlobal("fetch", request);
  const client = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 0 } } });
  const container = document.createElement("div");
  const root = createRoot(container);

  async function setConnected(isConnected: boolean) {
    vi.mocked(useNetworkState).mockReturnValue({ isConnected });
    await act(() => {
      root.render(createElement(QueryClientProvider, { client }, createElement(HomeScreen)));
    });
  }

  try {
    await setConnected(true);
    expect(request).toHaveBeenCalledTimes(1);
    await setConnected(false);
    await act(async () => {
      firstRequest.reject(new TypeError("Network request failed"));
      await vi.waitFor(() => expect(client.getQueryState(["health"])?.fetchStatus).toBe("paused"));
    });
    expect(container.textContent).toBe("Offline — will retry");
    expect(request).toHaveBeenCalledTimes(1);

    await setConnected(true);
    await vi.waitFor(() => expect(container.textContent).toBe("API: ok"));
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    await act(() => root.unmount());
    client.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
