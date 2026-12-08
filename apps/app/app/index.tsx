import { onlineManager, useQuery } from "@tanstack/react-query";
import { useNetworkState } from "expo-network";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { healthLabel, readHealth } from "../src/api/health";

export default function HomeScreen() {
  const { isConnected } = useNetworkState();
  useEffect(() => {
    if (isConnected !== undefined) onlineManager.setOnline(isConnected);
  }, [isConnected]);

  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => readHealth(signal),
    enabled: isConnected !== false,
  });
  const offline = isConnected === false || health.isPaused;

  return (
    <View style={styles.screen}>
      <Text accessibilityLiveRegion="polite" style={styles.status}>
        {offline ? "Offline — will retry" : healthLabel[health.status]}
      </Text>
      {health.isError && !offline && (
        <Pressable
          accessibilityRole="button"
          onPress={() => void health.refetch()}
          style={styles.retry}
        >
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff" },
  status: { color: "#142333", fontSize: 24, fontWeight: "600" },
  retry: {
    marginTop: 16,
    minHeight: 48,
    minWidth: 88,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 6,
    backgroundColor: "#17395a",
  },
  retryText: { fontSize: 16, color: "#ffffff" },
});
