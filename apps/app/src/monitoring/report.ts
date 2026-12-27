import { describeError } from "@ds/shared/error-report";
import { Platform } from "react-native";
import { ApiError, lostConnection } from "../api/client";
import { sendReport } from "./sentry";

type Problem = "screen_failed" | "page_error" | "action_failed" | "query_failed" | "test_report";

let screen = "/";
/** Remember the pattern of the open screen, such as /(owner)/students/[id]. */
export function showScreen(segments: readonly string[]) {
  screen = `/${segments.join("/")}`;
}

/** Things that happen on a normal day. The person sees a text, and nobody has to look. */
function expected(error: unknown) {
  return (
    // The API has already reported its own failures.
    error instanceof ApiError ||
    lostConnection(error) ||
    (error instanceof Error && error.name === "AbortError") ||
    // A text that the app itself shows, such as "Choose a file".
    (error instanceof Error && error.constructor === Error)
  );
}

const sent = new Set<string>();
/** Tell us about a mistake in the app, once for each open app. The error's text stays here. */
export function reportError(event: Problem, error: unknown) {
  if (error === null || error === undefined) return;
  if (event !== "screen_failed" && expected(error)) return;
  const summary = describeError(error);
  // A browser extension can fail on our page too.
  const own = Platform.OS === "web" ? globalThis.location?.origin : undefined;
  if (own && !summary.places.some(({ file }) => file.startsWith(own))) return;
  const key = JSON.stringify([event, screen, summary.type, summary.code, summary.places[0]]);
  if (sent.has(key) || sent.size >= 20) return;
  sent.add(key);
  void sendReport({ event, screen, platform: Platform.OS, summary }).catch(() => {});
}
