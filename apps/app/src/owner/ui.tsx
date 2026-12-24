import { useRouter } from "expo-router";
import type { PropsWithChildren } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { errorMessage } from "../api/client";
import { useSettings } from "../api/hooks/owner";
import { Button, Notice, Page, styles } from "../ui/forms";

export function State({
  query,
  empty,
}: {
  query: { isPending: boolean; error: Error | null; data?: unknown };
  empty?: string;
}) {
  if (query.error) return <Notice message={errorMessage(query.error)} />;
  if (query.isPending) return <Text style={styles.text}>Loading…</Text>;
  return empty && Array.isArray(query.data) && !query.data.length ? (
    <Text style={styles.text}>{empty}</Text>
  ) : null;
}
export function More({
  query,
  label,
}: {
  query: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
  label: string;
}) {
  return query.hasNextPage ? (
    <Button
      secondary
      label={query.isFetchingNextPage ? "Loading…" : `Load more ${label}`}
      disabled={query.isFetchingNextPage}
      onPress={() => void query.fetchNextPage()}
    />
  ) : null;
}
export function OwnerPage({
  title,
  wide,
  renderList,
  children,
}: PropsWithChildren<{
  title: string;
  wide?: boolean;
  renderList?: (header: React.ReactElement) => React.ReactNode;
}>) {
  const router = useRouter(),
    settings = useSettings();
  return (
    <Page
      title={title}
      wide={wide}
      renderList={settings.data ? renderList : undefined}
      before={
        <View style={styles.row}>
          <Button secondary label="‹ Home" onPress={() => router.replace("/(owner)/home")} />
          <Text style={ui.school}>{settings.data?.name}</Text>
        </View>
      }
    >
      <State query={settings} />
      {settings.data?.readOnly && <Notice message="This school is read-only" />}
      {settings.data && children}
    </Page>
  );
}
export function Choice({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled }}
      onPress={onPress}
      disabled={disabled}
      style={[ui.choice, selected && ui.selected, disabled && styles.disabled]}
    >
      <Text style={[styles.label, selected && ui.light]}>
        {selected ? "✓ " : ""}
        {label}
      </Text>
    </Pressable>
  );
}
export function Choices({
  label,
  options,
  selected,
  change,
  all,
}: {
  label: string;
  options: { id: string; name: string }[];
  selected: string;
  change: (id: string) => void;
  all?: string;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {all && <Choice label={all} selected={!selected} onPress={() => change("")} />}
        {options.map((o) => (
          <Choice
            key={o.id}
            label={o.name}
            selected={o.id === selected}
            onPress={() => change(o.id)}
          />
        ))}
      </View>
    </View>
  );
}
export const ui = StyleSheet.create({
  school: {
    flex: 1,
    alignSelf: "center",
    textAlign: "right",
    fontSize: 16,
    color: "#38574a",
    fontWeight: "600",
  },
  choice: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderColor: "#8da69b",
    minHeight: 48,
    // Long labels wrap instead of running off a phone screen.
    maxWidth: "100%",
    justifyContent: "center",
    backgroundColor: "white",
  },
  selected: { backgroundColor: "#155844", borderColor: "#155844" },
  light: { color: "white" },
  total: { fontSize: 22, fontWeight: "700", color: "#155844" },
  muted: { fontSize: 16, lineHeight: 22, color: "#526659" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: {
    borderRadius: 14,
    backgroundColor: "#fff",
    borderColor: "#ceddd5",
    borderWidth: 1,
    flexGrow: 1,
    flexBasis: 160,
    padding: 16,
    gap: 6,
  },
});
