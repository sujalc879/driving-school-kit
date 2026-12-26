import { type ErrorSummary, sentryException } from "@ds/shared/error-report";

export type Report = { event: string; screen: string; platform: string; summary: ErrorSummary };
type Sentry = typeof import("@sentry/react-native");

// Reports that we built ourselves. Nothing else may leave the app.
const ours = new WeakSet<object>();
let ready: Promise<Sentry> | undefined;

/**
 * Load Sentry for the first report. On the web its script is as big as half the app, so nobody
 * downloads it on a day without problems. All of its collectors are off: it would otherwise
 * record taps, addresses, requests and device data.
 */
function load(dsn: string) {
  return import("@sentry/react-native").then((sentry) => {
    sentry.init({
      dsn,
      environment: process.env.EXPO_PUBLIC_APP_ENV || undefined,
      release: process.env.EXPO_PUBLIC_APP_RELEASE || undefined,
      defaultIntegrations: false,
      integrations: [],
      sendDefaultPii: false,
      sendClientReports: false,
      attachStacktrace: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      maxBreadcrumbs: 0,
      beforeBreadcrumb: () => null,
      // The native crash handler adds device data that we could not check. M10 decides on it.
      enableNative: false,
      autoInitializeNativeSdk: false,
      enableNativeCrashHandling: false,
      enableAutoSessionTracking: false,
      enableAutoPerformanceTracing: false,
      beforeSend: (event, { originalException }) =>
        typeof originalException === "object" &&
        originalException !== null &&
        ours.has(originalException)
          ? event
          : null,
    });
    return sentry;
  });
}

export async function sendReport({ event, screen, platform, summary }: Report) {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  ready ??= load(dsn);
  const sentry = await ready.catch((error) => {
    // No connection right now. The next report tries again.
    ready = undefined;
    throw error;
  });
  const report = {
    level: "error" as const,
    exception: sentryException(summary),
    tags: { service: "app", event, screen, platform },
  };
  ours.add(report);
  sentry.captureEvent(report, { originalException: report });
}
