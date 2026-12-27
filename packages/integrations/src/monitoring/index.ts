import { describeError } from "@ds/shared/error-report";
import { now } from "@ds/shared/time";
import { type LogFields, safeFields, safeName } from "./fields.js";
import { type SentryOptions, startSentry } from "./sentry.js";

export type { LogFields } from "./fields.js";

/** The one way to write a log line or report an error. Neither can hold private data. */
export interface Monitor {
  info(event: string, fields?: LogFields): void;
  /** Worth reading in the log. It is not sent to Sentry. */
  warn(event: string, fields?: LogFields, error?: unknown): void;
  /** Somebody has to look at this. It also goes to Sentry, if that is configured. */
  error(event: string, fields?: LogFields, error?: unknown): void;
  /** Wait for reports that are still on their way, at most two seconds. */
  flush(): Promise<void>;
}
type Options = {
  env?: Record<string, string | undefined>;
  write?: (line: string) => void;
  transport?: SentryOptions["transport"];
};

export function monitor(
  service: "api" | "worker",
  { env = process.env, write, transport }: Options = {},
): Monitor {
  // Tests stay quiet and offline unless they ask for the lines or bring their own transport.
  const test = env.NODE_ENV === "test";
  const out = write ?? (test ? () => {} : (line: string) => console.log(line));
  const dsn = env.SENTRY_DSN?.trim();
  const sentry =
    dsn && (!test || transport)
      ? startSentry({
          dsn,
          service,
          environment: env.APP_ENV || undefined,
          release: env.APP_RELEASE || undefined,
          transport,
        })
      : undefined;

  function line(level: string, name: string, given: LogFields = {}, error?: unknown) {
    const event = safeName(name);
    const fields = safeFields(given);
    const summary = error === undefined ? undefined : describeError(error);
    const release = env.APP_RELEASE ? { release: env.APP_RELEASE.slice(0, 12) } : {};
    const time = now().toISOString();
    out(JSON.stringify({ time, level, service, ...release, event, ...fields, error: summary }));
    return { event, fields, summary };
  }
  return {
    info: (event, fields) => void line("info", event, fields),
    warn: (event, fields, error) => void line("warn", event, fields, error),
    error(event, fields, error) {
      const report = line("error", event, fields, error);
      // The line above is the record. A report that can't be sent must not cause another error.
      sentry?.send(report).catch(() => {});
    },
    async flush() {
      await sentry?.flush().catch(() => {});
    },
  };
}

/**
 * Write down why the program stops, then let Docker start it again. The signal SIGUSR2 asks for
 * one harmless error, so that somebody can see it arrive in Sentry.
 */
export function reportCrashes(log: Monitor) {
  process.on("SIGUSR2", () => log.error("test_report", {}, new Error("Test")));
  process.once("uncaughtException", (error) => {
    log.error("crash", {}, error);
    void log.flush().finally(() => process.exit(1));
  });
}
