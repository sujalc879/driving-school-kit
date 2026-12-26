import { z } from "zod";
import { roleSchema } from "./auth.ts";
import { schoolSummarySchema } from "./schools.ts";
import {
  messageViewSchema,
  templateNameSchema,
  templateSchema,
  whatsappStateSchema,
} from "./whatsapp.ts";

// An admin belongs to no school, so only admin requests may name one.
const page = {
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
};
const time = z.iso.datetime();
const count = z.int().nonnegative();
const schoolRef = { schoolId: z.uuid(), schoolName: z.string() };

/** Counts only. An admin who needs more opens the school's own screens. */
export const schoolUsageSchema = z.strictObject({
  trainers: count,
  students: count,
  activeEnrollments: count,
  // These three cover the last 30 days.
  lessons: count,
  receipts: count,
  messages: z.strictObject({ sent: count, failed: count, skipped: count }),
  phones: z.strictObject({ owner: count, trainers: count }),
  // The last 7 days.
  failedPushes: count,
  lastActiveAt: time.nullable(),
});
export const schoolDetailSchema = z.strictObject({
  school: schoolSummarySchema,
  usage: schoolUsageSchema,
  whatsapp: whatsappStateSchema.omit({ webUrl: true, schoolName: true, readOnly: true }),
  users: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string(),
      role: roleSchema.exclude(["admin"]),
      isActive: z.boolean(),
    }),
  ),
});

export const messageFilterSchema = z.enum(["attention", "skipped", "waiting", "sent"]);
export const adminMessagesQuerySchema = z.strictObject({
  ...page,
  schoolId: z.uuid().optional(),
  show: messageFilterSchema.optional(),
});
/** No name, phone number, text or amount. */
export const adminMessageSchema = z.strictObject({
  id: z.uuid(),
  ...schoolRef,
  createdAt: time,
  template: templateNameSchema,
  status: messageViewSchema.shape.status,
  reason: z.string().nullable(),
  attempt: z.int().positive().nullable(),
});
export const adminMessagesSchema = z.strictObject({
  items: z.array(adminMessageSchema),
  nextCursor: z.uuid().nullable(),
});

export const jobQueueSchema = z.enum(["whatsapp", "push", "receipts", "reports", "classroom"]);
export const jobTaskSchema = z.enum([
  "whatsapp.send",
  "whatsapp.inbound",
  "whatsapp.connect",
  "whatsapp.health",
  "whatsapp.hourly",
  "push.send",
  "push.receipts",
  "receipt.render",
  "outbox.sweep",
  "report.export",
  "schedule.generate",
  "nightly",
  "subscription.expire",
  "unknown",
]);
export const failedJobsQuerySchema = z.strictObject({
  queue: jobQueueSchema.default("whatsapp"),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
});
/** A job that used up its tries. The record it names says what went wrong. */
export const failedJobSchema = z.strictObject({
  id: z.string(),
  task: jobTaskSchema,
  schoolId: z.uuid().nullable(),
  schoolName: z.string().nullable(),
  recordId: z.uuid().nullable(),
  tries: count,
  failedAt: time.nullable(),
});
export const failedJobsSchema = z.strictObject({
  counts: z.record(jobQueueSchema, count),
  items: z.array(failedJobSchema),
  nextPage: count.nullable(),
});

const templateStatus = templateSchema.shape.status;
export const adminTemplatesSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      name: templateNameSchema,
      language: z.string(),
      version: z.int().positive(),
      text: z.string(),
      hasReceipt: z.boolean(),
      counts: z.record(templateStatus, count),
      /** Schools where Meta has not approved it, at most 100. */
      open: z.array(
        z.strictObject({ ...schoolRef, status: templateStatus, reason: z.string().nullable() }),
      ),
    }),
  ),
});

export const auditQuerySchema = z.strictObject({
  ...page,
  schoolId: z.uuid().optional(),
  actorId: z.uuid().optional(),
  entity: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
  entityId: z.uuid().optional(),
});
const recorded = z.record(z.string(), z.json()).nullable();
export const auditEntrySchema = z.strictObject({
  id: z.uuid(),
  at: time,
  ...schoolRef,
  /** Null for an automatic change. The name is null once the person is gone. */
  actor: z
    .strictObject({ id: z.uuid(), name: z.string().nullable(), role: roleSchema.nullable() })
    .nullable(),
  action: z.string(),
  entity: z.string(),
  entityId: z.uuid(),
  before: recorded,
  after: recorded,
});
export const auditPageSchema = z.strictObject({
  items: z.array(auditEntrySchema),
  nextCursor: z.uuid().nullable(),
});

export const startSupportSchema = z.strictObject({
  reason: z.string().trim().min(5, "Say why you need to look").max(200),
});
export const supportParamsSchema = z.strictObject({ viewId: z.uuid() });
export const supportViewSchema = z.strictObject({
  id: z.uuid(),
  schoolName: z.string(),
  expiresAt: time,
});

export type SupportView = z.infer<typeof supportViewSchema>;
export type SchoolDetail = z.infer<typeof schoolDetailSchema>;
export type SchoolUsage = z.infer<typeof schoolUsageSchema>;
export type MessageFilter = z.infer<typeof messageFilterSchema>;
export type AdminMessage = z.infer<typeof adminMessageSchema>;
export type AdminMessages = z.infer<typeof adminMessagesSchema>;
export type JobQueue = z.infer<typeof jobQueueSchema>;
export type JobTask = z.infer<typeof jobTaskSchema>;
export type FailedJob = z.infer<typeof failedJobSchema>;
export type FailedJobs = z.infer<typeof failedJobsSchema>;
export type AdminTemplates = z.infer<typeof adminTemplatesSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type AuditPage = z.infer<typeof auditPageSchema>;
