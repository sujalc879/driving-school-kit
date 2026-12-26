import { type ErrorSummary, sentryException } from "@ds/shared/error-report";
import { now } from "@ds/shared/time";
import type { ExhaustiveDataCollection, NodeOptions } from "@sentry/node";

export type Report = {
  event: string;
  /** Already checked by safeFields. */
  fields: Record<string, unknown>;
  summary?: ErrorSummary;
};
export type SentryOptions = {
  dsn: string;
  service: string;
  environment?: string;
  release?: string;
  /** Tests take the place of the network. */
  transport?: NodeOptions["transport"];
};

// Sentry stores data outside India. A report names the kind of address or job, never the
// school, the person, the record or the visitor's address. Our own log has those under the
// same request number.
const pause = 10 * 60_000;
const tags = ["requestId", "method", "route", "status", "code", "queue", "job", "role"] as const;

/**
 * Start Sentry without anything that collects data on its own. It never sees an error object,
 * a request or a query: we only hand it finished reports. Its version 11 would otherwise send
 * headers, cookies, bodies and database values.
 */
export function startSentry({ dsn, service, environment, release, transport }: SentryOptions) {
  const ours = new WeakSet<object>();
  /** When each problem was last sent. An outage must not use up the month's reports. */
  const sent = new Map<string, number>();
  function repeated({ event, fields, summary }: Report) {
    const [at] = summary?.places ?? [];
    const { code, queue, job, route } = fields;
    const key = JSON.stringify([event, summary?.type, summary?.code, at, code, queue, job, route]);
    const time = +now();
    const last = sent.get(key);
    if (last !== undefined && time - last < pause) return true;
    if (sent.size >= 500) sent.clear();
    sent.set(key, time);
    return false;
  }
  const ready = import("@sentry/node").then((sentry) => {
    sentry.initWithoutDefaultIntegrations({
      dsn,
      environment,
      release,
      transport,
      integrations: [],
      includeServerName: false,
      sendClientReports: false,
      maxBreadcrumbs: 0,
      beforeBreadcrumb: () => null,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        graphQL: { document: false, variables: false },
        genAI: { inputs: false, outputs: false },
        mcp: { inputs: false, outputs: false },
        databaseQueryData: false,
        queues: false,
        stackFrameVariables: false,
        frameContextLines: 0,
        // This type stops the build when a new version collects one more thing.
      } satisfies ExhaustiveDataCollection,
      // Nothing but our own reports may leave, whatever a later version adds.
      beforeSend: (event, { originalException }) =>
        typeof originalException === "object" &&
        originalException !== null &&
        ours.has(originalException)
          ? event
          : null,
    });
    return sentry;
  });
  // A broken package must never stop the program that it watches.
  ready.catch(() => {});
  return {
    async send(given: Report) {
      if (repeated(given)) return;
      const { event, fields, summary } = given;
      const sentry = await ready;
      const named = Object.fromEntries(
        tags.filter((tag) => fields[tag] !== undefined).map((tag) => [tag, String(fields[tag])]),
      );
      const report = {
        level: "error" as const,
        ...(summary ? { exception: sentryException(summary) } : { message: event }),
        // Without a place in the code, the same problem still has to land in one group.
        ...(summary?.places.length
          ? {}
          : { fingerprint: [event, named.code ?? "", named.queue ?? "", named.job ?? ""] }),
        tags: { service, event, ...named },
      };
      ours.add(report);
      sentry.captureEvent(report, { originalException: report });
    },
    async flush() {
      await (await ready).flush(2000);
    },
  };
}
