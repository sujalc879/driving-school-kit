import type { PropsWithChildren } from "react";
import { createContext, useContext, useState } from "react";
import { type Control, Controller, type FieldPath, type FieldValues } from "react-hook-form";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorMessage } from "../api/client";
import { reportError } from "../monitoring/report";

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f6f8f5" },
  content: { flexGrow: 1, alignItems: "center", paddingHorizontal: 20, paddingVertical: 36 },
  shell: { width: "100%", maxWidth: 640, gap: 18 },
  title: { fontSize: 32, lineHeight: 40, fontWeight: "700", color: "#163c37" },
  heading: { fontSize: 22, fontWeight: "600", color: "#163c37" },
  text: { fontSize: 17, lineHeight: 25, color: "#334942" },
  label: { fontSize: 16, fontWeight: "600", color: "#233f36" },
  card: {
    padding: 20,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#c9d5ce",
    borderRadius: 12,
    gap: 16,
  },
  field: { gap: 6 },
  input: {
    minHeight: 48,
    color: "#112d26",
    backgroundColor: "#fff",
    borderColor: "#768981",
    borderWidth: 1,
    borderRadius: 6,
    fontSize: 17,
    paddingHorizontal: 12,
  },
  button: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: "#14624d",
  },
  secondary: { backgroundColor: "#e6eee8" },
  disabled: { opacity: 0.55 },
  buttonText: { fontSize: 16, fontWeight: "600", color: "#fff" },
  secondaryText: { color: "#174938" },
  error: { fontSize: 16, lineHeight: 23, color: "#992a20" },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
});

const PageNoticeContext = createContext<React.ReactNode>(null);
/** Show the same notice at the top of every screen inside, within the phone's safe area. */
export const PageNotice = PageNoticeContext.Provider;

export function Page({
  title,
  children,
  wide,
  before,
  footer,
  renderList,
}: PropsWithChildren<{
  title: string;
  wide?: boolean;
  before?: React.ReactNode;
  footer?: React.ReactNode;
  renderList?: (header: React.ReactElement) => React.ReactNode;
}>) {
  const notice = useContext(PageNoticeContext);
  const header = (
    <View style={[styles.shell, wide && { maxWidth: 1240 }]}>
      {notice}
      {before}
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {children}
    </View>
  );
  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView
        style={styles.page}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {renderList ? (
          renderList(header)
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {header}
          </ScrollView>
        )}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export function Button({
  label,
  onPress,
  disabled,
  secondary,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}
export function Notice({ message }: { message?: string | null }) {
  return message ? (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
      {message}
    </Text>
  ) : null;
}
export function Field<T extends FieldValues>({
  name,
  control,
  label,
  optional,
  nullable,
  ...props
}: {
  name: FieldPath<T>;
  control: Control<T>;
  label: string;
  optional?: boolean;
  nullable?: boolean;
} & TextInputProps) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <View style={styles.field}>
          <Text style={styles.label}>{label}</Text>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={label}
            {...props}
            onBlur={field.onBlur}
            onChangeText={(value) => {
              props.onChangeText?.(value);
              field.onChange(
                value === "" && nullable ? null : value === "" && optional ? undefined : value,
              );
            }}
            value={field.value ?? ""}
            style={styles.input}
          />
          <Notice message={fieldState.error?.message} />
        </View>
      )}
    />
  );
}

export function useAction() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  // The lock covers consecutive presses before React renders the disabled button.
  const [lock] = useState(() => ({ pending: false }));
  async function run(action: () => Promise<unknown>) {
    if (lock.pending) return;
    lock.pending = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
      reportError("action_failed", err);
    } finally {
      lock.pending = false;
      setPending(false);
    }
  }
  return { run, pending, error };
}
