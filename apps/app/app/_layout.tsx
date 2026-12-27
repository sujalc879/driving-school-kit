import { today } from "@ds/shared/time";
import {
  focusManager,
  MutationCache,
  onlineManager,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { Slot } from "expo-router";
import { useEffect } from "react";
import { AppState, Platform, Text } from "react-native";
import { AuthProvider } from "../src/auth/context";
import { reportError, ScreenName, startMonitoring } from "../src/monitoring";
import { PushRegistration } from "../src/push";
import { styles } from "../src/ui/forms";

// Expo Router shows this instead of a screen that fails.
export { ErrorScreen as ErrorBoundary } from "../src/monitoring";

startMonitoring();
const onError = (error: unknown) => reportError("query_failed", error);
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: { queries: { retry: 3 }, mutations: { retry: false, networkMode: "always" } },
});
export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ScreenName />
        <NetworkBanner />
        <PushRegistration />
        <Slot />
      </AuthProvider>
    </QueryClientProvider>
  );
}

function NetworkBanner() {
  const { isConnected, isInternetReachable } = useNetworkState();
  const online = isConnected !== false && isInternetReachable !== false;
  useEffect(() => {
    // Browser visibility is handled by TanStack. Native screens also resume after a call.
    const subscription =
      Platform.OS !== "web"
        ? AppState.addEventListener("change", (state) => {
            focusManager.setFocused(state === "active");
          })
        : undefined;
    let day = today();
    const timer = setInterval(() => {
      const current = today();
      if (current === day) return;
      day = current;
      for (const role of ["trainer", "owner"])
        void queryClient.invalidateQueries({ queryKey: [role] });
    }, 30_000);
    return () => {
      clearInterval(timer);
      subscription?.remove();
    };
  }, []);
  useEffect(() => {
    onlineManager.setOnline(online);
  }, [online]);
  return !online ? (
    <Text accessibilityLiveRegion="polite" style={styles.text}>
      Offline — will retry
    </Text>
  ) : null;
}
