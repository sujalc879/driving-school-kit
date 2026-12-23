import { z } from "zod";
import { validPeriod } from "../fee-periods.ts";
import { dateSchema, listSchema, pageOf, shortText } from "./owner.ts";

export const periodSchema = z
  .strictObject({
    view: z.enum(["monthly", "quarterly", "yearly"]),
    period: z.string().max(10),
  })
  .refine(validPeriod, "Choose a valid month, financial quarter or financial year");
export const formatSchema = z.enum(["pdf", "xlsx"]);
const status = z.enum(["valid", "void"]);
export const feeReportQuerySchema = periodSchema.safeExtend({
  ...listSchema.shape,
  status: status.default("valid"),
});
const count = z.int().nonnegative();
const totals = z.strictObject({
  collectedPaise: count,
  cashPaise: count,
  upiPaise: count,
  receiptCount: count,
});
const summary = periodSchema.safeExtend({
  ...totals.shape,
  start: dateSchema,
  endExclusive: dateSchema,
  voidCount: count,
  breakdown: z
    .array(totals.extend({ bucket: dateSchema }))
    .min(3)
    .max(31),
  courses: z.array(totals.extend({ courseId: z.uuid(), courseName: shortText })),
});
const row = z
  .strictObject({
    id: z.uuid(),
    receiptNo: z.string().regex(/^[A-Za-z0-9-]{1,16}\/\d{4}-\d{2}\/\d{4,}$/),
    paidOn: dateSchema,
    studentName: shortText,
    courseName: shortText,
    amountPaise: z.int32().positive(),
    mode: z.enum(["cash", "upi"]),
    status,
    voidedAt: z.iso.datetime().nullable(),
  })
  .refine((r) => (r.status === "void") === (r.voidedAt !== null));
export const feeReportSchema = summary.safeExtend(pageOf(row).shape);
export const reportDocumentSchema = summary.safeExtend({
  schoolName: shortText,
  asOf: z.iso.datetime(),
  valid: z.array(row),
  voided: z.array(row),
});
export const requestExportSchema = periodSchema.safeExtend({
  format: formatSchema,
  clientRequestId: z.uuid(),
});
export const exportStateSchema = periodSchema.safeExtend({
  id: z.uuid(),
  format: formatSchema,
  status: z.enum(["pending", "ready", "failed", "expired"]),
  asOf: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});
export const reportJobSchema = z.strictObject({ schoolId: z.uuid(), exportId: z.uuid() });
export const exportMetadataSchema = periodSchema.safeExtend({
  exportId: z.uuid(),
  format: formatSchema,
  asOf: z.iso.datetime(),
  publishedAt: z.iso.datetime(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const file = z.strictObject({
  filename: z
    .string()
    .max(160)
    .regex(/^[A-Za-z0-9_-]+\.(pdf|xlsx)$/),
  format: formatSchema,
});
export const exportDownloadSchema = z
  .discriminatedUnion("kind", [
    file.extend({ kind: z.literal("local"), base64: z.string().min(4).max(22369624).base64() }),
    file.extend({
      kind: z.literal("s3"),
      url: z.url({ protocol: /^https$/ }),
      expiresAt: z.iso.datetime(),
    }),
  ])
  .refine((f) => f.filename.endsWith(`.${f.format}`));

export type Format = z.infer<typeof formatSchema>;
export type Period = z.infer<typeof periodSchema>;
export type FeeReportQuery = z.infer<typeof feeReportQuerySchema>;
export type Totals = z.infer<typeof totals>;
export type Summary = z.infer<typeof summary>;
export type ReportRow = z.infer<typeof row>;
export type FeeReport = z.infer<typeof feeReportSchema>;
export type ReportDocument = z.infer<typeof reportDocumentSchema>;
export type RequestExport = z.infer<typeof requestExportSchema>;
export type ExportState = z.infer<typeof exportStateSchema>;
export type ExportDownload = z.infer<typeof exportDownloadSchema>;
export type ReportJob = z.infer<typeof reportJobSchema>;
export type ExportMetadata = z.infer<typeof exportMetadataSchema>;
