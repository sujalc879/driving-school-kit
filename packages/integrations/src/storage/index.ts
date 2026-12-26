import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type Env, SettingError, setting } from "@ds/shared/settings";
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

/**
 * Where files go. Production has to choose. Without this check, receipts would land inside
 * the container and vanish with the next deployment.
 */
export function storageSettings(env: Env = process.env) {
  const production = env.NODE_ENV === "production";
  const driver = setting("STORAGE_DRIVER", z.enum(["local", "s3"]).optional(), env);
  if (!driver && production) throw new SettingError("STORAGE_DRIVER");
  if (driver === "s3") {
    if (env.NODE_ENV === "test") throw Error("Use local storage in tests");
    const text = z.string().min(1);
    return {
      driver,
      region: setting("AWS_REGION", text, env),
      bucket: setting("S3_BUCKET", text, env),
    } as const;
  }
  const directory = setting("STORAGE_LOCAL_DIR", z.string().optional(), env);
  if (production && !(directory && isAbsolute(directory)))
    throw new SettingError("STORAGE_LOCAL_DIR");
  return { driver: "local", directory: resolve(root, directory ?? ".data/storage") } as const;
}

function stores(schoolId: string) {
  const settings = storageSettings();
  if (settings.driver === "local") {
    const { directory } = settings;
    return {
      logos: createLocalLogoStore(directory, schoolId),
      exports: createLocalExportStore(directory, schoolId),
      receipts: createLocalReceiptStore(directory, schoolId),
    };
  }
  aws ??= awsStorage(settings.region);
  return createS3Stores(schoolId, settings.bucket, aws);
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
