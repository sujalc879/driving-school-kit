import { createHash } from "node:crypto";
import {
  type ExportMetadata,
  exportMetadataSchema,
  type Format,
  formatSchema,
} from "@ds/shared/contract";
import { z } from "zod";

export type LogoStore = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
};

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const metadataSchema = z.strictObject({ receiptFileId: z.uuid(), inputSha256: sha256, sha256 });
export type ReceiptMetadata = z.infer<typeof metadataSchema>;
export type ReceiptStore = {
  putIfAbsent(
    key: string,
    bytes: Uint8Array,
    metadata: ReceiptMetadata,
  ): Promise<"stored" | "exists">;
  read(key: string): Promise<{ bytes: Uint8Array; metadata: ReceiptMetadata; versionId?: string }>;
};
export type S3Receipts = ReceiptStore & {
  signGet(key: string, seconds: 3600, versionId: string): Promise<string>;
};
export class ReceiptNotFound extends Error {}

export const maxReceiptBytes = 8 * 1024 * 1024;
export const maxLogoBytes = 512 * 1024;

export function checkedReceipt(bytes: Uint8Array, input: unknown) {
  const metadata = metadataSchema.parse(input);
  if (
    bytes.length > maxReceiptBytes ||
    Buffer.from(bytes.subarray(0, 5)).toString() !== "%PDF-" ||
    createHash("sha256").update(bytes).digest("hex") !== metadata.sha256
  )
    throw new Error("Invalid receipt content");
  return { bytes, metadata };
}

export function checkLogoKey(schoolId: string, key: string) {
  const [, school, id] = /^schools\/([^/]+)\/logos\/([^/]+)\.(?:png|jpg)$/.exec(key) ?? [];
  if (school !== schoolId || !z.uuid().safeParse(school).success || !z.uuid().safeParse(id).success)
    throw new Error("Invalid logo key");
}

export function receiptKey(schoolId: string, receiptNo: string, kind: "original" | "void") {
  const [, fy, sequence] = /^[A-Za-z0-9-]{1,16}\/(\d{4}-\d{2})\/(\d{4,10})$/.exec(receiptNo) ?? [];
  if (
    !z.uuid().safeParse(schoolId).success ||
    !fy ||
    Number(fy.slice(-2)) !== (Number(fy.slice(0, 4)) + 1) % 100 ||
    !sequence ||
    Number(sequence) < 1 ||
    Number(sequence) > 2147483647 ||
    String(Number(sequence)).padStart(4, "0") !== sequence ||
    (kind !== "original" && kind !== "void")
  )
    throw new Error("Invalid receipt key");
  return `schools/${schoolId}/receipts/${fy}/${receiptNo}${kind === "void" ? "-void" : ""}.pdf`;
}

export function receiptFilename(key: string, schoolId?: string) {
  const [, school, number, suffix] =
    /^schools\/([^/]+)\/receipts\/[^/]+\/(.+?)(-void)?\.pdf$/.exec(key) ?? [];
  if (
    !school ||
    !number ||
    (schoolId !== undefined && school !== schoolId) ||
    key !== receiptKey(school, number, suffix ? "void" : "original")
  )
    throw new Error("Invalid receipt key");
  return `${number.replaceAll("/", "-")}${suffix ?? ""}.pdf`;
}

export type ExportStore = {
  putIfAbsent(
    key: string,
    bytes: Uint8Array,
    metadata: ExportMetadata,
  ): Promise<"stored" | "exists">;
  read(key: string): Promise<{ bytes: Uint8Array; metadata: ExportMetadata; versionId?: string }>;
  remove(key: string, versionId?: string): Promise<void>;
  resumeRemoval?(key: string): Promise<void>;
};
export type S3Exports = ExportStore & {
  signGet(key: string, seconds: number, versionId: string, signingDate?: Date): Promise<string>;
};
export class ExportNotFound extends Error {}

export const maxExportBytes = 16 * 1024 * 1024;
export const exportMime = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

export function exportKey(schoolId: string, exportId: string, format: Format) {
  z.uuid().parse(schoolId);
  z.uuid().parse(exportId);
  formatSchema.parse(format);
  return `schools/${schoolId}/exports/${exportId}.${format}`;
}

export function exportFilename(key: string, schoolId: string) {
  const [, id, extension] = /^schools\/[^/]+\/exports\/([^/]+)\.(xlsx|pdf)$/.exec(key) ?? [];
  const format = formatSchema.parse(extension);
  if (!id || key !== exportKey(schoolId, id, format)) throw new Error("Invalid export key");
  return `Fee-collection-${id}.${format}`;
}

export function checkedExport(key: string, schoolId: string, bytes: Uint8Array, input: unknown) {
  const metadata = exportMetadataSchema.parse(input);
  const signature = metadata.format === "pdf" ? "%PDF-" : "PK\x03\x04";
  if (
    key !== exportKey(schoolId, metadata.exportId, metadata.format) ||
    bytes.length > maxExportBytes ||
    Buffer.from(bytes.subarray(0, signature.length)).toString("latin1") !== signature ||
    createHash("sha256").update(bytes).digest("hex") !== metadata.sha256
  )
    throw new Error("Invalid export content");
  return { bytes, metadata };
}
