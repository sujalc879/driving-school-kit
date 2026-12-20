import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { Slot } from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";
import { AuthProvider } from "../src/auth/context";
import { styles } from "../src/ui/forms";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 3 }, mutations: { retry: false, networkMode: "always" } },
});
export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <NetworkBanner />
        <Slot />
      </AuthProvider>
    </QueryClientProvider>
  );
}

function NetworkBanner() {
  const { isConnected } = useNetworkState();
  useEffect(() => {
    if (isConnected !== undefined) onlineManager.setOnline(isConnected);
  }, [isConnected]);
  return isConnected === false ? (
    <Text accessibilityLiveRegion="polite" style={styles.text}>
      Offline — will retry
    </Text>
  ) : null;
}
