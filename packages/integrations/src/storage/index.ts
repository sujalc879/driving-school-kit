import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createLocalExportStore, createLocalLogoStore, createLocalReceiptStore } from "./local.js";
import { awsStorage, createS3Stores, type S3Adapter } from "./s3.js";
import type { ExportStore, LogoStore, ReceiptStore, S3Exports, S3Receipts } from "./types.js";

export { createLocalExportStore, createLocalLogoStore, createLocalReceiptStore } from "./local.js";
export { logoKeyConflict, validatedLogo } from "./logo.js";
export { createS3Stores, type S3Adapter } from "./s3.js";
export {
  ExportNotFound,
  type ExportStore,
  exportFilename,
  exportKey,
  exportMime,
  type LogoStore,
  maxExportBytes,
  maxReceiptBytes,
  type ReceiptMetadata,
  ReceiptNotFound,
  type ReceiptStore,
  receiptFilename,
  receiptKey,
  type S3Exports,
  type S3Receipts,
} from "./types.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
let aws: S3Adapter | undefined;
function stores(schoolId: string) {
  const driver = z.enum(["local", "s3"]).default("local").parse(process.env.STORAGE_DRIVER);
  if (driver === "local") {
    const directory = resolve(root, process.env.STORAGE_LOCAL_DIR || ".data/storage");
    return {
      logos: createLocalLogoStore(directory, schoolId),
      exports: createLocalExportStore(directory, schoolId),
      receipts: createLocalReceiptStore(directory, schoolId),
    };
  }
  const region = z.string().min(1).parse(process.env.AWS_REGION);
  const bucket = z.string().min(1).parse(process.env.S3_BUCKET);
  aws ??= awsStorage(region);
  return createS3Stores(schoolId, bucket, aws);
}

export function receiptStore(schoolId: string): ReceiptStore | S3Receipts {
  return stores(schoolId).receipts;
}
export function logoStore(schoolId: string): LogoStore {
  return stores(schoolId).logos;
}

export function exportStore(schoolId: string): ExportStore | S3Exports {
  return stores(schoolId).exports;
}
