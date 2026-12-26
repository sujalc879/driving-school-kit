import { today } from "@ds/shared/time";
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { Slot } from "expo-router";
import { useEffect } from "react";
import { AppState, Platform, Text } from "react-native";
import { AuthProvider } from "../src/auth/context";
import { PushRegistration } from "../src/push";
import { styles } from "../src/ui/forms";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 3 }, mutations: { retry: false, networkMode: "always" } },
});
export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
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
