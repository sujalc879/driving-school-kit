import { formatDate, formatINR, formatTime, istDate } from "@ds/shared";
import type { AuditEntry, JobQueue, JobTask, MessageFilter } from "@ds/shared/contract";

export const when = (instant: string) =>
  `${formatDate(istDate(new Date(instant)))} · ${formatTime(instant)}`;

export const messageFilters: { id: MessageFilter; name: string }[] = [
  { id: "attention", name: "Needs attention" },
  { id: "skipped", name: "Not sent" },
  { id: "waiting", name: "Waiting" },
  { id: "sent", name: "Sent" },
];

export const queueLabel: Record<JobQueue, string> = {
  whatsapp: "WhatsApp",
  push: "Push",
  receipts: "Receipts",
  reports: "Reports",
  classroom: "Schedule and plans",
};
export const taskLabel: Record<JobTask, string> = {
  "whatsapp.send": "Send a WhatsApp message",
  "whatsapp.inbound": "Read a WhatsApp event",
  "whatsapp.connect": "Connect a WhatsApp number",
  "whatsapp.health": "Check a WhatsApp connection",
  "whatsapp.hourly": "Start the hourly WhatsApp checks",
  "push.send": "Send a push",
  "push.receipts": "Read push receipts",
  "receipt.render": "Print a receipt",
  "outbox.sweep": "Look for lost jobs",
  "report.export": "Export a fee report",
  "schedule.generate": "Plan a student's classes",
  nightly: "Start the nightly schedule",
  "subscription.expire": "Expire ended plans",
  unknown: "Unknown job",
};

/** The record types that support searches for. The log holds a few more. */
export const recordTypes = [
  { id: "student", name: "Student" },
  { id: "enrollment", name: "Enrollment" },
  { id: "class_session", name: "Class" },
  { id: "payment", name: "Payment" },
  { id: "message", name: "WhatsApp message" },
  { id: "whatsapp_account", name: "WhatsApp connection" },
  { id: "trainer", name: "Trainer" },
  { id: "course", name: "Course" },
  { id: "school_holiday", name: "Holiday" },
  { id: "school", name: "School and plan" },
  { id: "support_view", name: "Support view" },
];
const actions: Record<string, string> = {
  create: "created",
  update: "changed",
  delete: "deleted",
  void: "voided",
  expire: "plan ended",
  start: "opened",
  end: "left",
  resend: "sent again",
  reset_password: "password reset",
  message_failed: "failed",
  whatsapp_action_needed: "needs attention",
};
const plain = (name: string) =>
  name
    .replaceAll("_", " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/ paise$/i, "")
    .toLowerCase();

export function entryTitle({ entity, action }: Pick<AuditEntry, "entity" | "action">) {
  const words = plain(entity);
  const record =
    recordTypes.find((type) => type.id === entity)?.name ??
    `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
  return `${record} · ${actions[action] ?? plain(action)}`;
}
export function entryActor({ actor }: Pick<AuditEntry, "actor">) {
  if (!actor) return "Automatic";
  const name = actor.name ?? "Former user";
  return actor.role ? `${name} (${actor.role === "admin" ? "support" : actor.role})` : name;
}

type Value = NonNullable<AuditEntry["after"]>[string];
function shown(name: string, value: Value): string {
  if (value === null) return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return /paise$/i.test(name) ? formatINR(value) : String(value);
  if (typeof value === "string") {
    if (/^\d{4}-\d\d-\d\d$/.test(value)) return formatDate(value);
    return /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? when(value) : value;
  }
  if (Array.isArray(value) && value.every((item) => typeof item !== "object"))
    return value.join(", ") || "none";
  return JSON.stringify(value);
}
/** One line for each value that an entry recorded, with the old value where it is known. */
export function entryLines({ before, after }: Pick<AuditEntry, "before" | "after">) {
  const names = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...names].map((name) => {
    const old = before?.[name];
    const now = after?.[name];
    if (now === undefined) return `${plain(name)}: was ${shown(name, old ?? null)}`;
    const text = shown(name, now);
    if (old === undefined || shown(name, old) === text) return `${plain(name)}: ${text}`;
    return `${plain(name)}: ${shown(name, old)} → ${text}`;
  });
}
