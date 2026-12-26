import { isIP } from "node:net";
import { type JobQueue, jobQueueSchema } from "@ds/shared/contract";

/** The only things a log line can say. Add a field here, with its pattern, before using it. */
export type LogFields = {
  /** Links a line, an answer to a client and a Sentry report. */
  requestId?: string;
  method?: string;
  /** The pattern of an address, such as /v1/owner/students/:id. Never the address itself. */
  route?: string;
  status?: number;
  ms?: number;
  /** One of our error codes, or another short code. */
  code?: string;
  schoolId?: string | null;
  userId?: string;
  /** The record that an address or a job names. */
  recordId?: string;
  role?: string;
  /** An admin is looking at this school. */
  support?: boolean;
  /** Needed to investigate a break-in. It stays in our own log. */
  ip?: string;
  queue?: JobQueue | "heartbeat";
  job?: string;
  attempt?: number;
  count?: number;
  minutes?: number;
};

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const eventName = /^[a-z]+(?:_[a-z]+)*$/;
const jobName = /^[a-z]+(?:\.[a-z]+)?$/;
// PAYMENT_EXCEEDS_BALANCE, 23505 or meta_131026. Seven digits could be part of a phone number.
const shortCode = /^(?!.*\d{7})(?:[A-Z][A-Z0-9_]{1,63}|[0-9A-Z]{5}|[a-z][a-z0-9_]{1,63})$/;
const text = (pattern: RegExp) => (value: unknown) =>
  typeof value === "string" && pattern.test(value);
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value);

const allowed: Record<keyof LogFields, (value: unknown) => boolean> = {
  requestId: text(uuid),
  method: text(/^[A-Z]{3,7}$/),
  route: text(/^(?!.*\d{4})\/[/\w:.*-]{0,160}$/),
  status: number,
  ms: number,
  code: text(shortCode),
  schoolId: text(uuid),
  userId: text(uuid),
  recordId: text(uuid),
  role: text(/^(?:owner|trainer|admin)$/),
  support: (value) => typeof value === "boolean",
  ip: (value) => typeof value === "string" && isIP(value) !== 0,
  queue: (value) => value === "heartbeat" || jobQueueSchema.safeParse(value).success,
  job: text(jobName),
  attempt: number,
  count: number,
  minutes: number,
};

/** Keep what has the expected form. Anything else was a mistake and could be private. */
export function safeFields(fields: LogFields): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    const check = Object.hasOwn(allowed, name) ? allowed[name as keyof LogFields] : undefined;
    if (check) safe[name] = check(value) ? value : "[removed]";
  }
  return safe;
}

export const safeName = (name: string) => (eventName.test(name) ? name : "unnamed");
