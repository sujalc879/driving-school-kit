import { type ErrorBoundaryProps, useSegments } from "expo-router";
import { useEffect } from "react";
import { Platform, Text } from "react-native";
import { Button, Page, styles } from "../ui/forms";
import { reportError, showScreen } from "./report";

export { reportError } from "./report";

type Handler = (error: unknown, fatal?: boolean) => void;
/** React Native keeps its last handler for uncaught errors here. */
type ErrorUtils = { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };

let watching = false;
/** Start once, before the first screen. Without an address for Sentry this changes nothing. */
export function startMonitoring() {
  if (watching || !process.env.EXPO_PUBLIC_SENTRY_DSN) return;
  watching = true;
  if (Platform.OS === "web") {
    window.addEventListener("error", ({ error }) => reportError("page_error", error));
    window.addEventListener("unhandledrejection", ({ reason }) =>
      reportError("page_error", reason),
    );
    // To see one harmless error arrive, type this into the console of the browser:
    // dispatchEvent(new Event("test-report"))
    window.addEventListener("test-report", () => reportError("test_report", new TypeError("Test")));
    return;
  }
  const { ErrorUtils: native } = globalThis as { ErrorUtils?: ErrorUtils };
  const before = native?.getGlobalHandler();
  native?.setGlobalHandler((error, fatal) => {
    reportError("page_error", error);
    before?.(error, fatal);
  });
}

/** Follow the open screen by its pattern. The address itself can name a record. */
export function ScreenName() {
  const segments = useSegments();
  useEffect(() => showScreen(segments), [segments]);
  return null;
}

/** Shown in place of a screen that failed. */
export function ErrorScreen({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportError("screen_failed", error), [error]);
  return (
    <Page title="Something went wrong">
      <Text style={styles.text}>This screen could not be shown. Nothing was changed.</Text>
      <Button label="Try again" onPress={() => void retry()} />
    </Page>
  );
}
